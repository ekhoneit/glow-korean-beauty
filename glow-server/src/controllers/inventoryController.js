// Inventory: dashboard, stock ledger, suppliers, purchases, supplier payments,
// purchase returns, stock adjustments (+ loss report) and ledger health.
//
// Stock quantities only ever change through UPDATEs on "Product"/"ProductVariant";
// the database trigger (utils/inventorySetup.js) writes each change into
// "StockMovements". Every write here first tags the transaction with
// setStockContext() so the ledger shows the right type and reference.
const prisma = require("../utils/db.js");
const { successResponse, errorResponse } = require("../utils/responseHandler");
const { setStockContext, actorOf } = require("../utils/stockContext");
const { schemaName } = require("../utils/inventorySetup");

const S = () => `"${schemaName()}"`;
const TX = { maxWait: 15000, timeout: 60000 };

// ---------------------------------------------------------------- helpers
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v) => (v === null || v === undefined || v === "" ? 0 : Number(String(v)));
const int = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
};

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const fail = (status, message) => {
    throw new HttpError(status, message);
};
const handle = (res, err, label) => {
    if (err instanceof HttpError) return errorResponse(res, err.message, err.status);
    console.error(`[inventory] ${label}:`, err);
    return errorResponse(res, err.message || "Something went wrong", 500);
};

// Store days are Bangladesh days (UTC+6, no DST): "2026-12-06" = 06 Dec 00:00 → 23:59:59.999 BD time
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const bdStart = (d) => (DATE_RE.test(d || "") ? new Date(`${d}T00:00:00.000+06:00`) : null);
const bdEnd = (d) => (DATE_RE.test(d || "") ? new Date(`${d}T23:59:59.999+06:00`) : null);
const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const range = (q) => {
    const start = bdStart(q.start);
    const end = bdEnd(q.end);
    const where = {};
    if (start) where.gte = start;
    if (end) where.lte = end;
    return { start, end, where: Object.keys(where).length ? where : undefined };
};
// A user-chosen document date (purchase / payment / return / adjustment):
// today → the actual time (so it sorts correctly), other days → noon BD time.
const docDate = (d) => {
    if (!DATE_RE.test(d || "") || d === bdToday()) return new Date();
    return new Date(`${d}T12:00:00.000+06:00`);
};

const variantLabelOf = (v) => {
    if (!v) return null;
    const attrs = v.attributes;
    if (attrs && typeof attrs === "object" && !Array.isArray(attrs)) {
        const label = Object.values(attrs).filter((x) => x !== null && x !== "").join(" / ");
        if (label) return label;
    }
    return v.sku || `Variant #${v.id}`;
};

const thumbOf = (p) => {
    let imgs = p?.images;
    if (typeof imgs === "string") {
        try {
            imgs = JSON.parse(imgs);
        } catch {
            imgs = [imgs];
        }
    }
    if (Array.isArray(imgs) && imgs.length) {
        const f = imgs[0];
        if (typeof f === "string") return f;
        if (f && typeof f === "object") return f.url || f.secure_url || null;
    }
    const vImg = p?.productVariants?.find((v) => v.image)?.image;
    return vImg || null;
};

// Next document number per prefix: PUR-00001, PRT-00001, SPY-00001, ADJ-00001
async function nextNo(tx, prefix) {
    const seq = await tx.sequence.upsert({
        where: { type: `INV-${prefix}` },
        update: { currentNumber: { increment: 1 } },
        create: { type: `INV-${prefix}`, currentNumber: 1 },
    });
    return `${prefix}-${String(seq.currentNumber).padStart(5, "0")}`;
}

/**
 * Validates stock lines and attaches product snapshots.
 * lines: [{ productId, productVariantId?, ...rest }]
 * - variant products must name one of their variants
 * - combo products hold no stock of their own and are refused
 */
async function resolveLines(tx, lines) {
    if (!Array.isArray(lines) || lines.length === 0) fail(400, "Add at least one product");
    const ids = [...new Set(lines.map((l) => int(l.productId)).filter(Boolean))];
    const products = await tx.product.findMany({
        where: { id: { in: ids } },
        select: {
            id: true, productName: true, sku: true, productType: true, quantity: true, costPrice: true,
            productVariants: { select: { id: true, sku: true, attributes: true, quantity: true, costPrice: true } },
        },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    return lines.map((l, i) => {
        const p = byId.get(int(l.productId));
        if (!p) fail(400, `Line ${i + 1}: product not found`);
        if (p.productType === "combo") fail(400, `${p.productName} is a combo — stock is kept on its component products`);
        const vid = int(l.productVariantId);
        let v = null;
        if (p.productType === "variant" || vid) {
            v = p.productVariants.find((x) => x.id === vid);
            if (!v) fail(400, `Choose a variant for ${p.productName}`);
        }
        return {
            ...l,
            productId: p.id,
            productVariantId: v ? v.id : null,
            productName: p.productName,
            variantLabel: v ? variantLabelOf(v) : null,
            sku: (v ? v.sku : p.sku) || null,
            currentQty: v ? v.quantity : p.quantity,
            currentCost: num(v ? v.costPrice : p.costPrice) || (v ? num(p.costPrice) : 0),
        };
    });
}

/**
 * Applies stock deltas in one round trip per table. Each row's UPDATE fires the
 * ledger trigger, so rows are merged per stock unit first (UPDATE ... FROM would
 * otherwise apply only one of two rows for the same product).
 * deltas: [{ productId, productVariantId, delta, cost? }] — cost set ⇒ weighted-average cost update
 */
async function applyStock(tx, deltas) {
    const merged = new Map();
    for (const d of deltas) {
        if (!d.delta) continue;
        const key = d.productVariantId ? `v${d.productVariantId}` : `p${d.productId}`;
        const m = merged.get(key) || { productId: d.productId, productVariantId: d.productVariantId || null, delta: 0, costQty: 0, costValue: 0 };
        m.delta += d.delta;
        if (d.cost !== undefined && d.cost !== null && d.delta > 0) {
            m.costQty += d.delta;
            m.costValue += d.delta * d.cost;
        }
        merged.set(key, m);
    }
    const rows = [...merged.values()].filter((m) => m.delta !== 0);
    for (const table of ["Product", "ProductVariant"]) {
        const part = rows.filter((r) => (table === "Product" ? !r.productVariantId : r.productVariantId));
        if (!part.length) continue;
        const params = [];
        const values = part.map((r, i) => {
            const withCost = r.costQty > 0;
            params.push(table === "Product" ? r.productId : r.productVariantId, r.delta, withCost ? round2(r.costValue / r.costQty) : 0, withCost);
            const b = i * 4;
            return `($${b + 1}::int, $${b + 2}::int, $${b + 3}::numeric, $${b + 4}::boolean)`;
        });
        // Weighted average: (on-hand × old cost + received × new cost) / (on-hand + received).
        // With nothing (or less than nothing) on hand, the new cost simply replaces the old one.
        await tx.$executeRawUnsafe(
            `UPDATE ${S()}."${table}" AS t
             SET quantity = t.quantity + v.d,
                 "costPrice" = CASE
                    WHEN NOT v.setcost THEN t."costPrice"
                    WHEN t.quantity > 0 THEN ROUND((t.quantity * COALESCE(t."costPrice", 0) + v.d * v.cost) / (t.quantity + v.d), 2)
                    ELSE v.cost END
             FROM (VALUES ${values.join(", ")}) AS v(id, d, cost, setcost)
             WHERE t.id = v.id`,
            ...params
        );
    }
}

// --------------------------------------------------------- stock units
// One row per stock-holding unit: single products, and each variant of variant products.
async function loadStockUnits() {
    const products = await prisma.product.findMany({
        where: { isArchived: false, deletedAt: null, NOT: { productType: "combo" } },
        select: {
            id: true, productName: true, sku: true, productType: true, quantity: true, quantityAlert: true,
            costPrice: true, price: true, images: true, trackQuantity: true, stockStatus: true,
            productVariants: { select: { id: true, sku: true, attributes: true, quantity: true, costPrice: true, price: true, image: true } },
        },
        orderBy: { productName: "asc" },
    });
    const units = [];
    for (const p of products) {
        const alert = p.quantityAlert ?? 10;
        const image = thumbOf(p);
        if (p.productType === "variant") {
            for (const v of p.productVariants) {
                units.push({
                    productId: p.id, productVariantId: v.id, productName: p.productName, variantLabel: variantLabelOf(v),
                    sku: v.sku, quantity: v.quantity, alertQty: alert, image: v.image || image,
                    costPrice: num(v.costPrice) || num(p.costPrice), price: num(v.price),
                });
            }
        } else {
            units.push({
                productId: p.id, productVariantId: null, productName: p.productName, variantLabel: null,
                sku: p.sku, quantity: p.quantity, alertQty: alert, image,
                costPrice: num(p.costPrice), price: num(p.price),
            });
        }
    }
    return { products, units };
}

const statusOf = (qty, alert) => (qty < 0 ? "negative" : qty === 0 ? "out" : qty <= alert ? "low" : "healthy");

// --------------------------------------------------------- dashboard
const getDashboard = async (req, res) => {
    try {
        const groupBy = req.query.groupBy === "variant" ? "variant" : "product";
        const { start, end, where } = range(req.query);
        const { units } = await loadStockUnits();

        // Rows for the health cards / attention list
        let rows;
        if (groupBy === "variant") {
            rows = units.map((u) => ({ ...u, status: statusOf(u.quantity, u.alertQty) }));
        } else {
            const byProduct = new Map();
            for (const u of units) {
                const r = byProduct.get(u.productId) || { ...u, productVariantId: null, variantLabel: null, quantity: 0, variants: 0, stockValue: 0, retailValue: 0 };
                r.quantity += u.quantity;
                if (u.productVariantId) r.variants += 1;
                r.stockValue += Math.max(0, u.quantity) * u.costPrice;
                r.retailValue += Math.max(0, u.quantity) * u.price;
                byProduct.set(u.productId, r);
            }
            rows = [...byProduct.values()].map((r) => ({ ...r, status: statusOf(r.quantity, r.alertQty) }));
        }
        const health = { total: rows.length, healthy: 0, low: 0, out: 0, negative: 0 };
        rows.forEach((r) => (health[r.status] += 1));

        // Stock value counts only stock on hand (negative stock is not an asset)
        let stockValue = 0, retailValue = 0, unitsOnHand = 0;
        for (const u of units) {
            if (u.quantity > 0) {
                stockValue += u.quantity * u.costPrice;
                retailValue += u.quantity * u.price;
                unitsOnHand += u.quantity;
            }
        }

        // Movement summary in range (from the ledger, so it always matches it)
        const grouped = await prisma.stockMovement.groupBy({
            by: ["type"],
            where: { createdAt: where, NOT: { type: "OPENING" } },
            _sum: { quantity: true },
            _count: { _all: true },
        });
        const sumOf = (...types) => grouped.filter((g) => types.includes(g.type)).reduce((s, g) => s + (g._sum.quantity || 0), 0);
        const movements = {
            sold: -sumOf("SALE"), // units that left with orders (net of re-deductions)
            restored: sumOf("SALE_RESTORE", "RETURN"), // cancelled / returned orders put back
            purchased: sumOf("PURCHASE", "PURCHASE_CANCEL"),
            purchaseReturned: -sumOf("PURCHASE_RETURN"),
            adjustments: sumOf("ADJUSTMENT"),
            manualEdits: sumOf("MANUAL_EDIT", "REMOVED", "RECONCILE"),
            netChange: grouped.reduce((s, g) => s + (g._sum.quantity || 0), 0),
            count: grouped.reduce((s, g) => s + g._count._all, 0),
        };

        // Daily in / out (BD days) for the chart
        const params = [];
        let cond = `"type" <> 'OPENING'`;
        if (start) { params.push(start); cond += ` AND "createdAt" >= $${params.length}`; }
        if (end) { params.push(end); cond += ` AND "createdAt" <= $${params.length}`; }
        const trend = await prisma.$queryRawUnsafe(
            `SELECT to_char(("createdAt" + interval '6 hours')::date, 'YYYY-MM-DD') AS day,
                    COALESCE(SUM(CASE WHEN quantity > 0 THEN quantity END), 0)::int AS "in",
                    COALESCE(SUM(CASE WHEN quantity < 0 THEN -quantity END), 0)::int AS "out"
             FROM ${S()}."StockMovements" WHERE ${cond}
             GROUP BY 1 ORDER BY 1 DESC LIMIT 62`,
            ...params
        );

        // Purchasing snapshot
        const [purchaseAgg, supplierBalances] = await Promise.all([
            prisma.purchase.aggregate({ where: { status: "RECEIVED", date: where }, _sum: { grandTotal: true }, _count: { _all: true } }),
            supplierBalanceMap(),
        ]);
        const payable = [...supplierBalances.values()].reduce((s, b) => s + Math.max(0, b.balance), 0);

        const attention = rows
            .filter((r) => r.status !== "healthy")
            .sort((a, b) => a.quantity - b.quantity);

        return successResponse(res, {
            success: true,
            data: {
                groupBy,
                health,
                value: { stockValue: round2(stockValue), retailValue: round2(retailValue), potentialProfit: round2(retailValue - stockValue), unitsOnHand },
                movements,
                trend: trend.reverse(),
                purchases: { count: purchaseAgg._count._all, amount: round2(num(purchaseAgg._sum.grandTotal)), supplierPayable: round2(payable) },
                attention,
                rows,
            },
        });
    } catch (err) {
        return handle(res, err, "dashboard");
    }
};

// --------------------------------------------------------- ledger
async function journalTotals(where, type) {
    const params = [];
    let cond = "true";
    if (where?.gte) { params.push(where.gte); cond += ` AND "createdAt" >= $${params.length}`; }
    if (where?.lte) { params.push(where.lte); cond += ` AND "createdAt" <= $${params.length}`; }
    if (type) { params.push(type); cond += ` AND "type" = $${params.length}`; }
    return prisma.$queryRawUnsafe(
        `SELECT COALESCE(SUM(CASE WHEN quantity > 0 THEN quantity END),0)::int AS "in",
                COALESCE(SUM(CASE WHEN quantity < 0 THEN -quantity END),0)::int AS "out"
         FROM ${S()}."StockMovements" WHERE ${cond}`,
        ...params
    );
}

const MOVE_LABEL = {
    OPENING: "Opening Stock", SALE: "Sale", SALE_RESTORE: "Order Restored", RETURN: "Customer Return",
    PURCHASE: "Purchase", PURCHASE_CANCEL: "Purchase Cancelled", PURCHASE_RETURN: "Purchase Return",
    ADJUSTMENT: "Adjustment", MANUAL_EDIT: "Manual Edit", REMOVED: "Variant Removed", RECONCILE: "Reconcile",
};

async function enrichMovements(list) {
    const orderIds = [...new Set(list.filter((m) => m.refType === "order" && m.refId).map((m) => m.refId))];
    const productIds = [...new Set(list.map((m) => m.productId))];
    const variantIds = [...new Set(list.map((m) => m.productVariantId).filter(Boolean))];
    const [orders, products, variants] = await Promise.all([
        orderIds.length ? prisma.onlineOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true, status: true } }) : [],
        prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, productName: true, sku: true, images: true } }),
        variantIds.length ? prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, sku: true, attributes: true } }) : [],
    ]);
    const oMap = new Map(orders.map((o) => [o.id, o]));
    const pMap = new Map(products.map((p) => [p.id, p]));
    const vMap = new Map(variants.map((v) => [v.id, v]));
    return list.map((m) => {
        const p = pMap.get(m.productId);
        const v = m.productVariantId ? vMap.get(m.productVariantId) : null;
        const o = m.refType === "order" ? oMap.get(m.refId) : null;
        return {
            ...m,
            typeLabel: MOVE_LABEL[m.type] || m.type,
            productName: p?.productName || `Product #${m.productId}`,
            variantLabel: m.productVariantId ? (v ? variantLabelOf(v) : `Variant #${m.productVariantId}`) : null,
            sku: (v ? v.sku : p?.sku) || null,
            orderNumber: o?.orderNumber || null,
            orderStatus: o?.status || null,
        };
    });
}

/**
 * GET /ledger?productId&variantId&start&end
 * - with productId: opening balance, every movement in range with running balance, closing
 *   (variant product without variantId → all its variants combined)
 * - without productId: movement journal across all products (paged)
 */
const getLedger = async (req, res) => {
    try {
        const { start, where } = range(req.query);
        const productId = int(req.query.productId);
        const variantId = int(req.query.variantId);
        const type = req.query.type && req.query.type !== "all" ? String(req.query.type) : undefined;

        if (!productId) {
            const page = Math.max(1, int(req.query.page) || 1);
            const limit = Math.min(1000, Math.max(1, int(req.query.limit) || 50));
            const w = { createdAt: where, ...(type ? { type } : {}) };
            const [total, list, agg] = await Promise.all([
                prisma.stockMovement.count({ where: w }),
                prisma.stockMovement.findMany({ where: w, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit }),
                journalTotals(where, type),
            ]);
            return successResponse(res, {
                success: true,
                data: { mode: "journal", movements: await enrichMovements(list), totals: agg[0], pagination: { page, limit, total, pages: Math.ceil(total / limit) } },
            });
        }

        const product = await prisma.product.findUnique({
            where: { id: productId },
            select: { id: true, productName: true, sku: true, productType: true, quantity: true, images: true, costPrice: true, productVariants: { select: { id: true, sku: true, attributes: true, quantity: true } } },
        });
        if (!product) fail(404, "Product not found");

        const unit = { productId };
        let currentQty;
        let variantLabel = null;
        if (variantId) {
            const v = product.productVariants.find((x) => x.id === variantId);
            if (!v) fail(404, "Variant not found");
            unit.productVariantId = variantId;
            currentQty = v.quantity;
            variantLabel = variantLabelOf(v);
        } else if (product.productType === "variant") {
            currentQty = product.productVariants.reduce((s, v) => s + v.quantity, 0) + product.quantity;
        } else {
            unit.productVariantId = null;
            currentQty = product.quantity;
        }

        const [openingAgg, list] = await Promise.all([
            start ? prisma.stockMovement.aggregate({ where: { ...unit, createdAt: { lt: start } }, _sum: { quantity: true } }) : { _sum: { quantity: 0 } },
            prisma.stockMovement.findMany({ where: { ...unit, createdAt: where }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
        ]);
        const opening = openingAgg._sum.quantity || 0;
        let running = opening;
        let totalIn = 0, totalOut = 0;
        const withBalance = list.map((m) => {
            running += m.quantity;
            if (m.quantity > 0) totalIn += m.quantity;
            else totalOut += -m.quantity;
            return { ...m, balance: running };
        });
        const shown = type ? withBalance.filter((m) => m.type === type) : withBalance;
        // Ledger total after the last movement must equal live stock (only meaningful when range reaches today)
        const allTime = await prisma.stockMovement.aggregate({ where: unit, _sum: { quantity: true } });

        return successResponse(res, {
            success: true,
            data: {
                mode: "product",
                product: { id: product.id, productName: product.productName, sku: product.sku, productType: product.productType, image: thumbOf(product), variantLabel, variantId: variantId || null },
                opening,
                totalIn,
                totalOut,
                closing: opening + totalIn - totalOut,
                currentStock: currentQty,
                inSync: (allTime._sum.quantity || 0) === currentQty,
                movements: await enrichMovements(shown),
            },
        });
    } catch (err) {
        return handle(res, err, "ledger");
    }
};

// --------------------------------------------------------- ledger health
async function driftRows() {
    return prisma.$queryRawUnsafe(`
        SELECT p.id AS "productId", NULL::int AS "productVariantId", p.quantity AS stock, COALESCE(m.s, 0)::int AS ledger
        FROM ${S()}."Product" p
        LEFT JOIN (SELECT "productId", SUM(quantity) AS s FROM ${S()}."StockMovements" WHERE "productVariantId" IS NULL GROUP BY "productId") m ON m."productId" = p.id
        WHERE p.quantity <> COALESCE(m.s, 0)
        UNION ALL
        SELECT v."productId", v.id, v.quantity, COALESCE(m.s, 0)::int
        FROM ${S()}."ProductVariant" v
        LEFT JOIN (SELECT "productVariantId", SUM(quantity) AS s FROM ${S()}."StockMovements" WHERE "productVariantId" IS NOT NULL GROUP BY "productVariantId") m ON m."productVariantId" = v.id
        WHERE v.quantity <> COALESCE(m.s, 0)`);
}

const getLedgerHealth = async (req, res) => {
    try {
        const [rows, trig] = await Promise.all([
            driftRows(),
            prisma.$queryRawUnsafe(
                `SELECT COUNT(*)::int AS n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE t.tgname = 'inv_stock_log' AND n.nspname = $1`,
                schemaName()
            ),
        ]);
        return successResponse(res, { success: true, data: { inSync: rows.length === 0, driftCount: rows.length, triggerActive: trig[0].n === 2, rows: rows.slice(0, 50) } });
    } catch (err) {
        return handle(res, err, "ledger health");
    }
};

// Writes a RECONCILE movement for any unit whose ledger total differs from live stock.
const reconcileLedger = async (req, res) => {
    try {
        const by = actorOf(req);
        const fixed = await prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`LOCK TABLE ${S()}."Product", ${S()}."ProductVariant" IN SHARE ROW EXCLUSIVE MODE`);
            const rows = await tx.$queryRawUnsafe(`
                SELECT p.id AS pid, NULL::int AS vid, p.quantity AS stock, COALESCE(m.s, 0)::int AS ledger
                FROM ${S()}."Product" p
                LEFT JOIN (SELECT "productId", SUM(quantity) AS s FROM ${S()}."StockMovements" WHERE "productVariantId" IS NULL GROUP BY "productId") m ON m."productId" = p.id
                WHERE p.quantity <> COALESCE(m.s, 0)
                UNION ALL
                SELECT v."productId", v.id, v.quantity, COALESCE(m.s, 0)::int
                FROM ${S()}."ProductVariant" v
                LEFT JOIN (SELECT "productVariantId", SUM(quantity) AS s FROM ${S()}."StockMovements" WHERE "productVariantId" IS NOT NULL GROUP BY "productVariantId") m ON m."productVariantId" = v.id
                WHERE v.quantity <> COALESCE(m.s, 0)`);
            if (rows.length) {
                await tx.stockMovement.createMany({
                    data: rows.map((r) => ({
                        productId: r.pid, productVariantId: r.vid, quantity: r.stock - r.ledger, balanceAfter: r.stock,
                        type: "RECONCILE", refLabel: "Ledger matched to live stock", createdBy: by,
                    })),
                });
            }
            return rows.length;
        }, TX);
        return successResponse(res, { success: true, message: fixed ? `${fixed} stock line(s) reconciled` : "Ledger already matches live stock", data: { fixed } });
    } catch (err) {
        return handle(res, err, "reconcile");
    }
};

// --------------------------------------------------------- suppliers
// balance > 0: we owe the supplier; balance < 0: advance paid to the supplier
async function supplierBalanceMap(ids) {
    const whereS = ids ? { supplierId: { in: ids } } : {};
    const [suppliers, purchases, payments, returns] = await Promise.all([
        prisma.supplier.findMany({ where: ids ? { id: { in: ids } } : {}, select: { id: true, openingDue: true } }),
        prisma.purchase.groupBy({ by: ["supplierId"], where: { ...whereS, status: "RECEIVED" }, _sum: { grandTotal: true }, _count: { _all: true } }),
        prisma.supplierPayment.groupBy({ by: ["supplierId"], where: whereS, _sum: { amount: true } }),
        prisma.purchaseReturn.groupBy({ by: ["supplierId"], where: whereS, _sum: { totalAmount: true } }),
    ]);
    const map = new Map();
    for (const s of suppliers) {
        const pu = purchases.find((x) => x.supplierId === s.id);
        const pa = payments.find((x) => x.supplierId === s.id);
        const re = returns.find((x) => x.supplierId === s.id);
        const openingDue = round2(num(s.openingDue));
        const totalPurchase = round2(num(pu?._sum.grandTotal));
        const totalPaid = round2(num(pa?._sum.amount));
        const totalReturn = round2(num(re?._sum.totalAmount));
        map.set(s.id, {
            openingDue, totalPurchase, totalPaid, totalReturn, purchaseCount: pu?._count._all || 0,
            balance: round2(openingDue + totalPurchase - totalPaid - totalReturn),
        });
    }
    return map;
}

const listSuppliers = async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const status = req.query.status;
        const where = {
            ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { phone: { contains: search } }, { company: { contains: search, mode: "insensitive" } }] } : {}),
            ...(status === "active" ? { status: true } : status === "inactive" ? { status: false } : {}),
        };
        const suppliers = await prisma.supplier.findMany({ where, orderBy: { id: "desc" } });
        const balances = await supplierBalanceMap(suppliers.map((s) => s.id));
        const data = suppliers.map((s) => ({ ...s, openingDue: num(s.openingDue), ...balances.get(s.id) }));
        const totals = data.reduce(
            (t, s) => ({
                openingDue: round2(t.openingDue + s.openingDue), totalPurchase: round2(t.totalPurchase + s.totalPurchase),
                totalPaid: round2(t.totalPaid + s.totalPaid), totalReturn: round2(t.totalReturn + s.totalReturn),
                payable: round2(t.payable + Math.max(0, s.balance)), advance: round2(t.advance + Math.max(0, -s.balance)),
            }),
            { openingDue: 0, totalPurchase: 0, totalPaid: 0, totalReturn: 0, payable: 0, advance: 0 }
        );
        return successResponse(res, { success: true, data, totals });
    } catch (err) {
        return handle(res, err, "list suppliers");
    }
};

const supplierFields = (b) => {
    const name = String(b.name || "").trim();
    if (!name) fail(400, "Supplier name is required");
    const openingDue = round2(num(b.openingDue));
    if (!Number.isFinite(openingDue)) fail(400, "Previous due must be a number");
    const opt = (v) => (v === undefined || v === null || String(v).trim() === "" ? null : String(v).trim());
    return {
        name, phone: opt(b.phone), email: opt(b.email), company: opt(b.company), address: opt(b.address), note: opt(b.note),
        openingDue, status: b.status === undefined ? true : Boolean(b.status),
    };
};

const createSupplier = async (req, res) => {
    try {
        const supplier = await prisma.supplier.create({ data: supplierFields(req.body) });
        return successResponse(res, "Supplier added", supplier, 201);
    } catch (err) {
        return handle(res, err, "create supplier");
    }
};

const updateSupplier = async (req, res) => {
    try {
        const id = int(req.params.id);
        const supplier = await prisma.supplier.update({ where: { id }, data: supplierFields(req.body) });
        return successResponse(res, "Supplier updated", supplier);
    } catch (err) {
        if (err.code === "P2025") return errorResponse(res, "Supplier not found", 404);
        return handle(res, err, "update supplier");
    }
};

const deleteSupplier = async (req, res) => {
    try {
        const id = int(req.params.id);
        const [p, pay, r] = await Promise.all([
            prisma.purchase.count({ where: { supplierId: id } }),
            prisma.supplierPayment.count({ where: { supplierId: id } }),
            prisma.purchaseReturn.count({ where: { supplierId: id } }),
        ]);
        if (p || pay || r) fail(400, "This supplier has purchases or payments. Mark it inactive instead of deleting.");
        await prisma.supplier.delete({ where: { id } });
        return successResponse(res, "Supplier deleted", null);
    } catch (err) {
        return handle(res, err, "delete supplier");
    }
};

// Statement: opening due, purchases, payments and returns in date order with running balance
const getSupplierStatement = async (req, res) => {
    try {
        const id = int(req.params.id);
        const supplier = await prisma.supplier.findUnique({ where: { id } });
        if (!supplier) fail(404, "Supplier not found");
        const { start, where } = range(req.query);
        const [purchases, payments, returns, balances] = await Promise.all([
            prisma.purchase.findMany({ where: { supplierId: id, status: "RECEIVED" }, select: { id: true, purchaseNo: true, date: true, invoiceNo: true, grandTotal: true, note: true } }),
            prisma.supplierPayment.findMany({ where: { supplierId: id }, select: { id: true, paymentNo: true, date: true, amount: true, method: true, reference: true, note: true, purchase: { select: { purchaseNo: true } } } }),
            prisma.purchaseReturn.findMany({ where: { supplierId: id }, select: { id: true, returnNo: true, date: true, totalAmount: true, reason: true, purchase: { select: { purchaseNo: true } } } }),
            supplierBalanceMap([id]),
        ]);
        const entries = [
            ...purchases.map((p) => ({ kind: "purchase", id: p.id, no: p.purchaseNo, date: p.date, description: `Purchase${p.invoiceNo ? ` · Bill ${p.invoiceNo}` : ""}`, debit: 0, credit: round2(num(p.grandTotal)) })),
            ...payments.map((p) => ({ kind: "payment", id: p.id, no: p.paymentNo, date: p.date, description: `Payment (${p.method})${p.purchase ? ` · ${p.purchase.purchaseNo}` : ""}${p.reference ? ` · ${p.reference}` : ""}`, debit: round2(num(p.amount)), credit: 0 })),
            ...returns.map((r) => ({ kind: "return", id: r.id, no: r.returnNo, date: r.date, description: `Purchase return${r.purchase ? ` · ${r.purchase.purchaseNo}` : ""}${r.reason ? ` · ${r.reason}` : ""}`, debit: round2(num(r.totalAmount)), credit: 0 })),
        ].sort((a, b) => new Date(a.date) - new Date(b.date) || a.kind.localeCompare(b.kind));

        // credit = we owe more (purchase); debit = we owe less (payment / return)
        let opening = round2(num(supplier.openingDue));
        const inRange = [];
        for (const e of entries) {
            const t = new Date(e.date);
            if (start && t < start) opening = round2(opening + e.credit - e.debit);
            else if (!where?.lte || t <= where.lte) inRange.push(e);
        }
        let running = opening;
        const rows = inRange.map((e) => {
            running = round2(running + e.credit - e.debit);
            return { ...e, balance: running };
        });
        const totalCredit = round2(rows.reduce((s, e) => s + e.credit, 0));
        const totalDebit = round2(rows.reduce((s, e) => s + e.debit, 0));
        return successResponse(res, {
            success: true,
            data: { supplier: { ...supplier, openingDue: num(supplier.openingDue), ...balances.get(id) }, opening, totalCredit, totalDebit, closing: round2(opening + totalCredit - totalDebit), entries: rows },
        });
    } catch (err) {
        return handle(res, err, "supplier statement");
    }
};

// --------------------------------------------------------- purchases
const purchaseInclude = {
    supplier: { select: { id: true, name: true, phone: true } },
    items: true,
    payments: { select: { id: true, paymentNo: true, amount: true, date: true, method: true, reference: true, note: true, createdBy: true }, orderBy: { date: "asc" } },
    returns: { select: { id: true, returnNo: true, totalAmount: true, date: true }, orderBy: { date: "asc" } },
};

const shapePurchase = (p) => {
    const paid = round2(p.payments.reduce((s, x) => s + num(x.amount), 0));
    const returned = round2(p.returns.reduce((s, x) => s + num(x.totalAmount), 0));
    const grandTotal = round2(num(p.grandTotal));
    const quantity = p.items.reduce((s, i) => s + i.quantity, 0);
    return {
        ...p,
        subtotal: num(p.subtotal), otherCost: num(p.otherCost), discount: num(p.discount), grandTotal,
        items: p.items.map((i) => ({ ...i, unitCost: num(i.unitCost), lineTotal: num(i.lineTotal) })),
        payments: p.payments.map((x) => ({ ...x, amount: num(x.amount) })),
        returns: p.returns.map((x) => ({ ...x, totalAmount: num(x.totalAmount) })),
        quantity,
        paid,
        returned,
        // what is still owed on this bill (a cancelled bill owes nothing; its payments become advance)
        due: p.status === "CANCELLED" ? 0 : round2(Math.max(0, grandTotal - paid - returned)),
    };
};

const listPurchases = async (req, res) => {
    try {
        const { where } = range(req.query);
        const page = Math.max(1, int(req.query.page) || 1);
        const limit = Math.min(1000, Math.max(1, int(req.query.limit) || 20));
        const search = String(req.query.search || "").trim();
        const productId = int(req.query.productId);
        const w = {
            date: where,
            ...(int(req.query.supplierId) ? { supplierId: int(req.query.supplierId) } : {}),
            ...(req.query.status && req.query.status !== "all" ? { status: String(req.query.status) } : {}),
            ...(productId ? { items: { some: { productId } } } : {}),
            ...(search ? { OR: [{ purchaseNo: { contains: search, mode: "insensitive" } }, { invoiceNo: { contains: search, mode: "insensitive" } }, { supplier: { name: { contains: search, mode: "insensitive" } } }] } : {}),
        };
        const [total, list, all] = await Promise.all([
            prisma.purchase.count({ where: w }),
            prisma.purchase.findMany({ where: w, include: purchaseInclude, orderBy: [{ date: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit }),
            // totals + item summary over every page of the filter
            prisma.purchase.findMany({ where: w, include: purchaseInclude }),
        ]);
        const shapedAll = all.map(shapePurchase);
        const counted = shapedAll.filter((p) => p.status !== "CANCELLED");
        const totals = counted.reduce(
            (t, p) => ({
                quantity: t.quantity + p.quantity, subtotal: round2(t.subtotal + p.subtotal), otherCost: round2(t.otherCost + p.otherCost),
                discount: round2(t.discount + p.discount), grandTotal: round2(t.grandTotal + p.grandTotal), paid: round2(t.paid + p.paid),
                returned: round2(t.returned + p.returned), due: round2(t.due + p.due),
            }),
            { quantity: 0, subtotal: 0, otherCost: 0, discount: 0, grandTotal: 0, paid: 0, returned: 0, due: 0 }
        );
        const summary = new Map();
        for (const p of counted) {
            for (const i of p.items) {
                const key = `${i.productId}-${i.productVariantId || 0}`;
                const s = summary.get(key) || { productId: i.productId, productVariantId: i.productVariantId, productName: i.productName, variantLabel: i.variantLabel, sku: i.sku, quantity: 0, returnedQty: 0, amount: 0 };
                s.quantity += i.quantity;
                s.returnedQty += i.returnedQty;
                s.amount = round2(s.amount + i.lineTotal);
                summary.set(key, s);
            }
        }
        const itemSummary = [...summary.values()]
            .map((s) => ({ ...s, avgCost: s.quantity ? round2(s.amount / s.quantity) : 0 }))
            .sort((a, b) => b.quantity - a.quantity);
        return successResponse(res, {
            success: true,
            data: list.map(shapePurchase),
            totals,
            itemSummary,
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (err) {
        return handle(res, err, "list purchases");
    }
};

const getPurchase = async (req, res) => {
    try {
        const p = await prisma.purchase.findUnique({ where: { id: int(req.params.id) }, include: purchaseInclude });
        if (!p) fail(404, "Purchase not found");
        return successResponse(res, { success: true, data: shapePurchase(p) });
    } catch (err) {
        return handle(res, err, "get purchase");
    }
};

// Landed unit cost: the bill's other cost and discount spread over items by value
const landedCost = (unitCost, subtotal, grandTotal) => (subtotal > 0 ? round2(unitCost * (grandTotal / subtotal)) : unitCost);

async function receiveStock(tx, purchase, by) {
    await setStockContext(tx, { type: "PURCHASE", refType: "purchase", refId: purchase.id, refLabel: `Purchase ${purchase.purchaseNo}`, by });
    const subtotal = num(purchase.subtotal);
    const grandTotal = num(purchase.grandTotal);
    await applyStock(
        tx,
        purchase.items.map((i) => ({
            productId: i.productId,
            productVariantId: i.productVariantId,
            delta: i.quantity,
            cost: purchase.updateCost ? landedCost(num(i.unitCost), subtotal, grandTotal) : undefined,
        }))
    );
}

const createPurchase = async (req, res) => {
    try {
        const b = req.body || {};
        const by = actorOf(req);
        const supplierId = int(b.supplierId);
        const status = b.status === "ORDERED" ? "ORDERED" : "RECEIVED";
        const otherCost = round2(num(b.otherCost));
        const discount = round2(num(b.discount));
        const paidAmount = round2(num(b.paidAmount));
        if (otherCost < 0 || discount < 0 || paidAmount < 0) fail(400, "Amounts cannot be negative");

        const result = await prisma.$transaction(async (tx) => {
            const supplier = await tx.supplier.findUnique({ where: { id: supplierId || 0 } });
            if (!supplier) fail(400, "Choose a supplier");
            const lines = await resolveLines(tx, b.items);
            const items = lines.map((l, i) => {
                const quantity = int(l.quantity);
                const unitCost = round2(num(l.unitCost));
                if (!quantity || quantity < 1) fail(400, `Line ${i + 1}: quantity must be at least 1`);
                if (!(unitCost >= 0)) fail(400, `Line ${i + 1}: unit cost must be 0 or more`);
                return {
                    productId: l.productId, productVariantId: l.productVariantId, productName: l.productName, variantLabel: l.variantLabel,
                    sku: l.sku, quantity, unitCost, lineTotal: round2(quantity * unitCost),
                };
            });
            const subtotal = round2(items.reduce((s, i) => s + i.lineTotal, 0));
            const grandTotal = round2(subtotal + otherCost - discount);
            if (grandTotal < 0) fail(400, "Discount is more than the bill");
            if (paidAmount > grandTotal) fail(400, `Paid amount (৳${paidAmount}) is more than the bill (৳${grandTotal})`);

            const purchase = await tx.purchase.create({
                data: {
                    purchaseNo: await nextNo(tx, "PUR"), supplierId, date: docDate(b.date), invoiceNo: b.invoiceNo ? String(b.invoiceNo).trim() : null,
                    status, receivedAt: status === "RECEIVED" ? new Date() : null, subtotal, otherCost, discount, grandTotal,
                    updateCost: b.updateCost === undefined ? true : Boolean(b.updateCost), note: b.note ? String(b.note).trim() : null, createdBy: by,
                    items: { create: items },
                },
                include: { items: true },
            });
            if (status === "RECEIVED") await receiveStock(tx, purchase, by);
            if (paidAmount > 0) {
                await tx.supplierPayment.create({
                    data: {
                        paymentNo: await nextNo(tx, "SPY"), supplierId, purchaseId: purchase.id, date: docDate(b.date), amount: paidAmount,
                        method: b.paymentMethod || "Cash", note: `Paid with ${purchase.purchaseNo}`, createdBy: by,
                    },
                });
            }
            return purchase.id;
        }, TX);
        const full = await prisma.purchase.findUnique({ where: { id: result }, include: purchaseInclude });
        return successResponse(res, status === "RECEIVED" ? "Purchase saved and stock received" : "Purchase order saved", shapePurchase(full), 201);
    } catch (err) {
        return handle(res, err, "create purchase");
    }
};

const receivePurchase = async (req, res) => {
    try {
        const by = actorOf(req);
        const id = int(req.params.id);
        await prisma.$transaction(async (tx) => {
            // the status flip is the lock: only one request can move ORDERED → RECEIVED
            const flipped = await tx.purchase.updateMany({ where: { id, status: "ORDERED" }, data: { status: "RECEIVED", receivedAt: new Date() } });
            if (!flipped.count) fail(400, "Only an ordered (not yet received) purchase can be received");
            const purchase = await tx.purchase.findUnique({ where: { id }, include: { items: true } });
            await receiveStock(tx, purchase, by);
        }, TX);
        const full = await prisma.purchase.findUnique({ where: { id }, include: purchaseInclude });
        return successResponse(res, "Stock received", shapePurchase(full));
    } catch (err) {
        return handle(res, err, "receive purchase");
    }
};

const cancelPurchase = async (req, res) => {
    try {
        const by = actorOf(req);
        const id = int(req.params.id);
        await prisma.$transaction(async (tx) => {
            const purchase = await tx.purchase.findUnique({ where: { id }, include: { items: true, returns: { select: { id: true } } } });
            if (!purchase) fail(404, "Purchase not found");
            if (purchase.status === "CANCELLED") fail(400, "Purchase is already cancelled");
            if (purchase.returns.length) fail(400, "This purchase has returns. Delete the returns first, then cancel.");
            const flipped = await tx.purchase.updateMany({ where: { id, status: purchase.status }, data: { status: "CANCELLED" } });
            if (!flipped.count) fail(409, "Purchase changed meanwhile, reload and try again");
            if (purchase.status === "RECEIVED") {
                await setStockContext(tx, { type: "PURCHASE_CANCEL", refType: "purchase", refId: id, refLabel: `Purchase ${purchase.purchaseNo} cancelled`, by });
                await applyStock(tx, purchase.items.map((i) => ({ productId: i.productId, productVariantId: i.productVariantId, delta: -i.quantity })));
            }
        }, TX);
        const full = await prisma.purchase.findUnique({ where: { id }, include: purchaseInclude });
        return successResponse(res, "Purchase cancelled", shapePurchase(full));
    } catch (err) {
        return handle(res, err, "cancel purchase");
    }
};

// Details that do not touch stock or money
const updatePurchaseInfo = async (req, res) => {
    try {
        const id = int(req.params.id);
        const b = req.body || {};
        const data = {};
        if (b.invoiceNo !== undefined) data.invoiceNo = b.invoiceNo ? String(b.invoiceNo).trim() : null;
        if (b.note !== undefined) data.note = b.note ? String(b.note).trim() : null;
        if (b.date !== undefined && DATE_RE.test(b.date)) data.date = docDate(b.date);
        const p = await prisma.purchase.update({ where: { id }, data, include: purchaseInclude });
        return successResponse(res, "Purchase updated", shapePurchase(p));
    } catch (err) {
        if (err.code === "P2025") return errorResponse(res, "Purchase not found", 404);
        return handle(res, err, "update purchase");
    }
};

// Only bills that never moved stock and have no payments can be deleted
const deletePurchase = async (req, res) => {
    try {
        const id = int(req.params.id);
        const p = await prisma.purchase.findUnique({ where: { id }, include: { payments: { select: { id: true } }, returns: { select: { id: true } } } });
        if (!p) fail(404, "Purchase not found");
        if (p.status === "RECEIVED") fail(400, "A received purchase cannot be deleted. Cancel it instead (stock is taken back out).");
        if (p.payments.length) fail(400, "This purchase has payments. Delete the payments first.");
        await prisma.purchase.delete({ where: { id } });
        return successResponse(res, "Purchase deleted", null);
    } catch (err) {
        return handle(res, err, "delete purchase");
    }
};

// --------------------------------------------------------- supplier payments
const listPayments = async (req, res) => {
    try {
        const { where } = range(req.query);
        const w = {
            date: where,
            ...(int(req.query.supplierId) ? { supplierId: int(req.query.supplierId) } : {}),
            ...(int(req.query.purchaseId) ? { purchaseId: int(req.query.purchaseId) } : {}),
        };
        const list = await prisma.supplierPayment.findMany({
            where: w,
            include: { supplier: { select: { id: true, name: true } }, purchase: { select: { id: true, purchaseNo: true } } },
            orderBy: [{ date: "desc" }, { id: "desc" }],
            take: 500,
        });
        const data = list.map((p) => ({ ...p, amount: num(p.amount) }));
        return successResponse(res, { success: true, data, total: round2(data.reduce((s, p) => s + p.amount, 0)) });
    } catch (err) {
        return handle(res, err, "list payments");
    }
};

const createPayment = async (req, res) => {
    try {
        const b = req.body || {};
        const amount = round2(num(b.amount));
        if (!(amount > 0)) fail(400, "Amount must be more than 0");
        const supplierId = int(b.supplierId);
        const purchaseId = int(b.purchaseId);
        const payment = await prisma.$transaction(async (tx) => {
            const supplier = await tx.supplier.findUnique({ where: { id: supplierId || 0 } });
            if (!supplier) fail(400, "Choose a supplier");
            if (purchaseId) {
                const p = await tx.purchase.findUnique({ where: { id: purchaseId }, include: purchaseInclude });
                if (!p || p.supplierId !== supplierId) fail(400, "That purchase does not belong to this supplier");
                if (p.status === "CANCELLED") fail(400, "That purchase is cancelled");
                const due = shapePurchase(p).due;
                if (amount > due) fail(400, `Amount is more than the due of ${p.purchaseNo} (৳${due})`);
            }
            return tx.supplierPayment.create({
                data: {
                    paymentNo: await nextNo(tx, "SPY"), supplierId, purchaseId: purchaseId || null, date: docDate(b.date), amount,
                    method: b.method || "Cash", reference: b.reference ? String(b.reference).trim() : null, note: b.note ? String(b.note).trim() : null,
                    createdBy: actorOf(req),
                },
            });
        }, TX);
        return successResponse(res, "Payment recorded", { ...payment, amount: num(payment.amount) }, 201);
    } catch (err) {
        return handle(res, err, "create payment");
    }
};

const deletePayment = async (req, res) => {
    try {
        await prisma.supplierPayment.delete({ where: { id: int(req.params.id) } });
        return successResponse(res, "Payment deleted", null);
    } catch (err) {
        if (err.code === "P2025") return errorResponse(res, "Payment not found", 404);
        return handle(res, err, "delete payment");
    }
};

// --------------------------------------------------------- purchase returns
const returnInclude = {
    supplier: { select: { id: true, name: true } },
    purchase: { select: { id: true, purchaseNo: true } },
    items: true,
};
const shapeReturn = (r) => ({
    ...r,
    totalAmount: num(r.totalAmount),
    quantity: r.items.reduce((s, i) => s + i.quantity, 0),
    items: r.items.map((i) => ({ ...i, unitCost: num(i.unitCost), lineTotal: num(i.lineTotal) })),
});

const listReturns = async (req, res) => {
    try {
        const { where } = range(req.query);
        const productId = int(req.query.productId);
        const w = {
            date: where,
            ...(int(req.query.supplierId) ? { supplierId: int(req.query.supplierId) } : {}),
            ...(productId ? { items: { some: { productId } } } : {}),
        };
        const list = await prisma.purchaseReturn.findMany({ where: w, include: returnInclude, orderBy: [{ date: "desc" }, { id: "desc" }], take: 500 });
        const data = list.map(shapeReturn);
        return successResponse(res, {
            success: true,
            data,
            totals: { quantity: data.reduce((s, r) => s + r.quantity, 0), amount: round2(data.reduce((s, r) => s + r.totalAmount, 0)) },
        });
    } catch (err) {
        return handle(res, err, "list returns");
    }
};

/**
 * POST /purchase-returns
 * { purchaseId, date, reason, note, items: [{ purchaseItemId, quantity, unitCost? }] }
 * Stock goes out, the supplier's payable goes down by Σ qty × unit cost.
 */
const createReturn = async (req, res) => {
    try {
        const b = req.body || {};
        const by = actorOf(req);
        const purchaseId = int(b.purchaseId);
        const id = await prisma.$transaction(async (tx) => {
            const purchase = await tx.purchase.findUnique({ where: { id: purchaseId || 0 }, include: { items: true } });
            if (!purchase) fail(400, "Choose the purchase you are returning from");
            if (purchase.status !== "RECEIVED") fail(400, "Only received purchases can be returned");
            const wanted = (Array.isArray(b.items) ? b.items : []).filter((i) => int(i.quantity) > 0);
            if (!wanted.length) fail(400, "Enter a return quantity for at least one item");
            const items = wanted.map((w) => {
                const pi = purchase.items.find((x) => x.id === int(w.purchaseItemId));
                if (!pi) fail(400, "Item is not part of this purchase");
                const quantity = int(w.quantity);
                const left = pi.quantity - pi.returnedQty;
                if (quantity > left) fail(400, `${pi.productName}${pi.variantLabel ? ` (${pi.variantLabel})` : ""}: only ${left} left to return`);
                const unitCost = w.unitCost === undefined || w.unitCost === "" ? num(pi.unitCost) : round2(num(w.unitCost));
                if (!(unitCost >= 0)) fail(400, "Unit cost must be 0 or more");
                return { pi, quantity, unitCost, lineTotal: round2(quantity * unitCost) };
            });
            const totalAmount = round2(items.reduce((s, i) => s + i.lineTotal, 0));
            const ret = await tx.purchaseReturn.create({
                data: {
                    returnNo: await nextNo(tx, "PRT"), supplierId: purchase.supplierId, purchaseId: purchase.id, date: docDate(b.date), totalAmount,
                    reason: b.reason ? String(b.reason).trim() : null, note: b.note ? String(b.note).trim() : null, createdBy: by,
                    items: {
                        create: items.map((i) => ({
                            purchaseItemId: i.pi.id, productId: i.pi.productId, productVariantId: i.pi.productVariantId, productName: i.pi.productName,
                            variantLabel: i.pi.variantLabel, sku: i.pi.sku, quantity: i.quantity, unitCost: i.unitCost, lineTotal: i.lineTotal,
                        })),
                    },
                },
            });
            // guarded increment: fails if a parallel return already used up the quantity
            for (const i of items) {
                const ok = await tx.purchaseItem.updateMany({
                    where: { id: i.pi.id, returnedQty: { lte: i.pi.quantity - i.quantity } },
                    data: { returnedQty: { increment: i.quantity } },
                });
                if (!ok.count) fail(409, `${i.pi.productName}: return quantity changed meanwhile, reload and try again`);
            }
            await setStockContext(tx, { type: "PURCHASE_RETURN", refType: "purchase_return", refId: ret.id, refLabel: `Return ${ret.returnNo} (${purchase.purchaseNo})`, by });
            await applyStock(tx, items.map((i) => ({ productId: i.pi.productId, productVariantId: i.pi.productVariantId, delta: -i.quantity })));
            return ret.id;
        }, TX);
        const full = await prisma.purchaseReturn.findUnique({ where: { id }, include: returnInclude });
        return successResponse(res, "Purchase return saved", shapeReturn(full), 201);
    } catch (err) {
        return handle(res, err, "create return");
    }
};

const deleteReturn = async (req, res) => {
    try {
        const by = actorOf(req);
        const id = int(req.params.id);
        await prisma.$transaction(async (tx) => {
            const ret = await tx.purchaseReturn.findUnique({ where: { id }, include: { items: true } });
            if (!ret) fail(404, "Return not found");
            for (const i of ret.items) {
                if (i.purchaseItemId) {
                    await tx.purchaseItem.updateMany({ where: { id: i.purchaseItemId, returnedQty: { gte: i.quantity } }, data: { returnedQty: { decrement: i.quantity } } });
                }
            }
            await setStockContext(tx, { type: "PURCHASE_RETURN", refType: "purchase_return", refId: id, refLabel: `Return ${ret.returnNo} deleted (stock back)`, by });
            await applyStock(tx, ret.items.map((i) => ({ productId: i.productId, productVariantId: i.productVariantId, delta: i.quantity })));
            await tx.purchaseReturn.delete({ where: { id } });
        }, TX);
        return successResponse(res, "Return deleted and stock put back", null);
    } catch (err) {
        return handle(res, err, "delete return");
    }
};

// --------------------------------------------------------- stock adjustments
const ADJ_REASONS = {
    ADDITION: ["Stock Count Correction", "Found Stock", "Customer Return (manual)", "Gift / Free Stock Received", "Other"],
    SUBTRACTION: ["Damaged", "Expired", "Lost / Missing", "Theft", "Sample / Tester", "Gift / Promotion", "Personal Use", "Stock Count Correction", "Other"],
};

const adjustmentFilter = (q) => {
    const { where } = range(q);
    const itemWhere = {};
    if (q.type === "ADDITION" || q.type === "SUBTRACTION") itemWhere.type = q.type;
    if (q.reason && q.reason !== "all") itemWhere.reason = String(q.reason);
    if (int(q.productId)) itemWhere.productId = int(q.productId);
    return { where, itemWhere };
};

const shapeAdjustment = (a) => ({
    ...a,
    items: a.items.map((i) => ({ ...i, unitCost: num(i.unitCost), lineValue: num(i.lineValue) })),
    addedQty: a.items.filter((i) => i.type === "ADDITION").reduce((s, i) => s + i.quantity, 0),
    removedQty: a.items.filter((i) => i.type === "SUBTRACTION").reduce((s, i) => s + i.quantity, 0),
    lossValue: round2(a.items.filter((i) => i.type === "SUBTRACTION").reduce((s, i) => s + num(i.lineValue), 0)),
});

const listAdjustments = async (req, res) => {
    try {
        const { where, itemWhere } = adjustmentFilter(req.query);
        const hasItemFilter = Object.keys(itemWhere).length > 0;
        const list = await prisma.stockAdjustment.findMany({
            where: { date: where, ...(hasItemFilter ? { items: { some: itemWhere } } : {}) },
            include: { items: { orderBy: { id: "asc" } } },
            orderBy: [{ date: "desc" }, { id: "desc" }],
            take: 500,
        });
        return successResponse(res, { success: true, data: list.map(shapeAdjustment), reasons: ADJ_REASONS });
    } catch (err) {
        return handle(res, err, "list adjustments");
    }
};

/**
 * POST /adjustments { date, note, items: [{ productId, productVariantId, type, reason, quantity }] }
 * Values every line at the unit's current cost price (for the loss report).
 */
const createAdjustment = async (req, res) => {
    try {
        const b = req.body || {};
        const by = actorOf(req);
        const id = await prisma.$transaction(async (tx) => {
            const lines = await resolveLines(tx, b.items);
            const items = lines.map((l, i) => {
                const type = l.type === "SUBTRACTION" ? "SUBTRACTION" : l.type === "ADDITION" ? "ADDITION" : null;
                if (!type) fail(400, `Line ${i + 1}: choose Addition or Subtraction`);
                const quantity = int(l.quantity);
                if (!quantity || quantity < 1) fail(400, `Line ${i + 1}: quantity must be at least 1`);
                const reason = String(l.reason || "").trim();
                if (!reason) fail(400, `Line ${i + 1}: choose a reason`);
                return {
                    productId: l.productId, productVariantId: l.productVariantId, productName: l.productName, variantLabel: l.variantLabel, sku: l.sku,
                    type, reason, quantity, unitCost: round2(l.currentCost), lineValue: round2(quantity * l.currentCost),
                };
            });
            const adj = await tx.stockAdjustment.create({
                data: { adjustmentNo: await nextNo(tx, "ADJ"), date: docDate(b.date), note: b.note ? String(b.note).trim() : null, createdBy: by, items: { create: items } },
            });
            await setStockContext(tx, {
                type: "ADJUSTMENT", refType: "adjustment", refId: adj.id, by,
                refLabel: `Adjustment ${adj.adjustmentNo}${items.length === 1 ? ` · ${items[0].reason}` : ""}`,
            });
            await applyStock(tx, items.map((i) => ({ productId: i.productId, productVariantId: i.productVariantId, delta: i.type === "ADDITION" ? i.quantity : -i.quantity })));
            return adj.id;
        }, TX);
        const full = await prisma.stockAdjustment.findUnique({ where: { id }, include: { items: true } });
        return successResponse(res, "Stock adjusted", shapeAdjustment(full), 201);
    } catch (err) {
        return handle(res, err, "create adjustment");
    }
};

const deleteAdjustment = async (req, res) => {
    try {
        const by = actorOf(req);
        const id = int(req.params.id);
        await prisma.$transaction(async (tx) => {
            const adj = await tx.stockAdjustment.findUnique({ where: { id }, include: { items: true } });
            if (!adj) fail(404, "Adjustment not found");
            await setStockContext(tx, { type: "ADJUSTMENT", refType: "adjustment", refId: id, refLabel: `Adjustment ${adj.adjustmentNo} deleted (reversed)`, by });
            await applyStock(tx, adj.items.map((i) => ({ productId: i.productId, productVariantId: i.productVariantId, delta: i.type === "ADDITION" ? -i.quantity : i.quantity })));
            await tx.stockAdjustment.delete({ where: { id } });
        }, TX);
        return successResponse(res, "Adjustment deleted and reversed", null);
    } catch (err) {
        return handle(res, err, "delete adjustment");
    }
};

// Loss report: what left stock through subtractions, valued at cost, by reason and by product
const getLossReport = async (req, res) => {
    try {
        const { where, itemWhere } = adjustmentFilter(req.query);
        const items = await prisma.stockAdjustmentItem.findMany({
            where: { ...itemWhere, adjustment: { date: where } },
            include: { adjustment: { select: { adjustmentNo: true, date: true, createdBy: true } } },
        });
        const loss = items.filter((i) => i.type === "SUBTRACTION");
        const gain = items.filter((i) => i.type === "ADDITION");
        const group = (list, keyFn, base) => {
            const m = new Map();
            for (const i of list) {
                const k = keyFn(i);
                const g = m.get(k) || { ...base(i), quantity: 0, value: 0, entries: 0 };
                g.quantity += i.quantity;
                g.value = round2(g.value + num(i.lineValue));
                g.entries += 1;
                m.set(k, g);
            }
            return [...m.values()].sort((a, b) => b.value - a.value || b.quantity - a.quantity);
        };
        const lossValue = round2(loss.reduce((s, i) => s + num(i.lineValue), 0));
        const gainValue = round2(gain.reduce((s, i) => s + num(i.lineValue), 0));
        return successResponse(res, {
            success: true,
            data: {
                lossQty: loss.reduce((s, i) => s + i.quantity, 0),
                lossValue,
                gainQty: gain.reduce((s, i) => s + i.quantity, 0),
                gainValue,
                netValue: round2(gainValue - lossValue),
                byReason: group(loss, (i) => i.reason, (i) => ({ reason: i.reason })),
                byProduct: group(loss, (i) => `${i.productId}-${i.productVariantId || 0}`, (i) => ({ productId: i.productId, productVariantId: i.productVariantId, productName: i.productName, variantLabel: i.variantLabel, sku: i.sku })),
                lines: loss
                    .sort((a, b) => new Date(b.adjustment.date) - new Date(a.adjustment.date))
                    .map((i) => ({ ...i, unitCost: num(i.unitCost), lineValue: num(i.lineValue) })),
            },
        });
    } catch (err) {
        return handle(res, err, "loss report");
    }
};

// --------------------------------------------------------- product picker
// Stock-holding units matching a search (single products + each variant), with cost
const searchStockUnits = async (req, res) => {
    try {
        const q = String(req.query.search || "").trim();
        const products = await prisma.product.findMany({
            where: {
                isArchived: false, deletedAt: null, NOT: { productType: "combo" },
                ...(q ? { OR: [{ productName: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }, { productVariants: { some: { sku: { contains: q, mode: "insensitive" } } } }] } : {}),
            },
            select: {
                id: true, productName: true, sku: true, productType: true, quantity: true, costPrice: true, price: true, images: true,
                productVariants: { select: { id: true, sku: true, attributes: true, quantity: true, costPrice: true, price: true, image: true } },
            },
            orderBy: { productName: "asc" },
            take: 20,
        });
        const data = [];
        for (const p of products) {
            const image = thumbOf(p);
            if (p.productType === "variant") {
                for (const v of p.productVariants) {
                    data.push({ key: `${p.id}-${v.id}`, productId: p.id, productVariantId: v.id, productName: p.productName, variantLabel: variantLabelOf(v), sku: v.sku, quantity: v.quantity, costPrice: num(v.costPrice) || num(p.costPrice), price: num(v.price), image: v.image || image });
                }
            } else {
                data.push({ key: `${p.id}-0`, productId: p.id, productVariantId: null, productName: p.productName, variantLabel: null, sku: p.sku, quantity: p.quantity, costPrice: num(p.costPrice), price: num(p.price), image });
            }
        }
        return successResponse(res, { success: true, data: data.slice(0, 40) });
    } catch (err) {
        return handle(res, err, "search units");
    }
};

// --------------------------------------------------------- combos
// A combo holds no stock of its own: each one sold takes its component products' stock.
// Shows every combo with its components and how many full sets their stock can make.
const getCombos = async (req, res) => {
    try {
        const combos = await prisma.product.findMany({
            where: { productType: "combo", isArchived: false, deletedAt: null },
            select: {
                id: true, productName: true, sku: true, price: true, images: true, status: true,
                comboItems: {
                    orderBy: { sortOrder: "asc" },
                    select: { quantity: true, product: { select: { id: true, productName: true, sku: true, quantity: true, quantityAlert: true, trackQuantity: true, images: true, productType: true } } },
                },
            },
            orderBy: { productName: "asc" },
        });
        const data = combos.map((c) => {
            const items = c.comboItems.map((ci) => {
                const per = Math.max(1, Number(ci.quantity) || 1);
                const stock = Number(ci.product.quantity) || 0;
                return {
                    productId: ci.product.id, productName: ci.product.productName, sku: ci.product.sku, image: thumbOf(ci.product),
                    perCombo: per, stock, trackQuantity: ci.product.trackQuantity !== false,
                    setsFromThis: Math.max(0, Math.floor(stock / per)), alert: ci.product.quantityAlert ?? 10,
                };
            });
            // the component that runs out first decides how many combos can be packed
            const sets = items.length ? Math.min(...items.map((i) => i.setsFromThis)) : 0;
            const limitedBy = items.length ? items.find((i) => i.setsFromThis === sets) : null;
            return { id: c.id, productName: c.productName, sku: c.sku, price: Number(c.price) || 0, image: thumbOf(c), status: c.status, items, setsAvailable: sets, limitedBy: limitedBy ? limitedBy.productName : null };
        });
        return res.json({ success: true, data });
    } catch (err) {
        return handle(res, err);
    }
};

module.exports = {
    getDashboard, getCombos, getLedger, getLedgerHealth, reconcileLedger, searchStockUnits,
    listSuppliers, createSupplier, updateSupplier, deleteSupplier, getSupplierStatement,
    listPurchases, getPurchase, createPurchase, receivePurchase, cancelPurchase, updatePurchaseInfo, deletePurchase,
    listPayments, createPayment, deletePayment,
    listReturns, createReturn, deleteReturn,
    listAdjustments, createAdjustment, deleteAdjustment, getLossReport,
    ADJ_REASONS,
    // shared with other stock-moving modules (Employee Sales)
    helpers: { resolveLines, applyStock, nextNo, range, round2, num, int, fail, handle, TX, docDate, bdStart, bdEnd, bdToday },
};
