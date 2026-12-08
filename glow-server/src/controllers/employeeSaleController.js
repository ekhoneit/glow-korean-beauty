// Employee Sales: staff purchases entered by hand from the admin panel.
// Only the employee's name (ID optional), the products and the price charged.
// Stock leaves exactly like an order sale: ledger type SALE (refType employee_sale),
// and it may go below zero, the same as orders. Cancelling puts the stock back (SALE_RESTORE).
const prisma = require("../utils/db.js");
const { successResponse } = require("../utils/responseHandler");
const { setStockContext, actorOf } = require("../utils/stockContext");
const { helpers } = require("./inventoryController");

const { resolveLines, applyStock, nextNo, range, round2, num, int, fail, handle, TX } = helpers;

const MAX_LINES = 100;
const MAX_PRICE = 10000000;

const shape = (s) => ({
    ...s,
    totalAmount: num(s.totalAmount),
    regularAmount: num(s.regularAmount),
    costAmount: num(s.costAmount),
    discount: round2(num(s.regularAmount) - num(s.totalAmount)),
    profit: round2(num(s.totalAmount) - num(s.costAmount)),
    items: (s.items || []).map((i) => ({
        ...i,
        unitPrice: num(i.unitPrice),
        regularPrice: num(i.regularPrice),
        costPrice: num(i.costPrice),
        lineTotal: num(i.lineTotal),
    })),
});

// GET /api/employee-sales?start&end&search&status
const listEmployeeSales = async (req, res) => {
    try {
        const { where: createdAt } = range(req.query);
        const search = String(req.query.search || "").trim();
        const status = ["COMPLETED", "CANCELLED"].includes(req.query.status) ? req.query.status : null;
        const where = {
            ...(createdAt ? { createdAt } : {}),
            ...(status ? { status } : {}),
            ...(search
                ? {
                      OR: [
                          { employeeName: { contains: search, mode: "insensitive" } },
                          { employeeId: { contains: search, mode: "insensitive" } },
                          { saleNo: { contains: search, mode: "insensitive" } },
                          { items: { some: { productName: { contains: search, mode: "insensitive" } } } },
                      ],
                  }
                : {}),
        };
        const list = await prisma.employeeSale.findMany({
            where,
            include: { items: { orderBy: { id: "asc" } } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 500,
        });
        const sales = list.map(shape);
        // totals count completed sales only; cancelled ones gave their stock back
        const done = sales.filter((s) => s.status === "COMPLETED");
        const totals = {
            sales: done.length,
            cancelled: sales.length - done.length,
            units: done.reduce((t, s) => t + s.totalQty, 0),
            amount: round2(done.reduce((t, s) => t + s.totalAmount, 0)),
            regularAmount: round2(done.reduce((t, s) => t + s.regularAmount, 0)),
            costAmount: round2(done.reduce((t, s) => t + s.costAmount, 0)),
            employees: new Set(done.map((s) => `${s.employeeName.toLowerCase()}|${s.employeeId || ""}`)).size,
        };
        totals.discount = round2(totals.regularAmount - totals.amount);
        totals.profit = round2(totals.amount - totals.costAmount);
        return successResponse(res, { success: true, data: sales, totals });
    } catch (err) {
        return handle(res, err, "list employee sales");
    }
};

/**
 * POST /api/employee-sales
 * { employeeName, employeeId?, items: [{ productId, productVariantId?, quantity, unitPrice }] }
 */
const createEmployeeSale = async (req, res) => {
    try {
        const b = req.body || {};
        const by = actorOf(req);
        const employeeName = String(b.employeeName || "").trim().replace(/\s+/g, " ");
        const employeeId = String(b.employeeId || "").trim() || null;
        if (employeeName.length < 2) fail(400, "Employee name is required");
        if (employeeName.length > 100) fail(400, "Employee name is too long");
        if (employeeId && employeeId.length > 50) fail(400, "Employee ID is too long");
        if (Array.isArray(b.items) && b.items.length > MAX_LINES) fail(400, `At most ${MAX_LINES} products per sale`);

        const id = await prisma.$transaction(async (tx) => {
            const lines = await resolveLines(tx, b.items);

            // website price now (kept on the line to show the staff discount)
            const productIds = [...new Set(lines.map((l) => l.productId))];
            const variantIds = lines.map((l) => l.productVariantId).filter(Boolean);
            const [products, variants] = await Promise.all([
                tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, price: true } }),
                variantIds.length ? tx.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, price: true } }) : [],
            ]);
            const pPrice = new Map(products.map((p) => [p.id, num(p.price)]));
            const vPrice = new Map(variants.map((v) => [v.id, num(v.price)]));

            const items = lines.map((l, i) => {
                const quantity = int(l.quantity);
                if (!quantity || quantity < 1 || quantity > 100000) fail(400, `Line ${i + 1}: quantity must be at least 1`);
                const raw = l.unitPrice;
                const unitPrice = Number(raw);
                if (raw === undefined || raw === null || raw === "" || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > MAX_PRICE) {
                    fail(400, `Line ${i + 1}: enter the price for ${l.productName}`);
                }
                const regularPrice = l.productVariantId ? vPrice.get(l.productVariantId) || 0 : pPrice.get(l.productId) || 0;
                return {
                    productId: l.productId,
                    productVariantId: l.productVariantId,
                    productName: l.productName,
                    variantLabel: l.variantLabel,
                    sku: l.sku,
                    quantity,
                    unitPrice: round2(unitPrice),
                    regularPrice: round2(regularPrice),
                    costPrice: round2(l.currentCost),
                    lineTotal: round2(quantity * unitPrice),
                };
            });

            const sale = await tx.employeeSale.create({
                data: {
                    saleNo: await nextNo(tx, "EMP"),
                    employeeName,
                    employeeId,
                    totalQty: items.reduce((t, i) => t + i.quantity, 0),
                    totalAmount: round2(items.reduce((t, i) => t + i.lineTotal, 0)),
                    regularAmount: round2(items.reduce((t, i) => t + i.quantity * i.regularPrice, 0)),
                    costAmount: round2(items.reduce((t, i) => t + i.quantity * i.costPrice, 0)),
                    createdBy: by,
                    items: { create: items },
                },
            });
            await setStockContext(tx, {
                type: "SALE",
                refType: "employee_sale",
                refId: sale.id,
                refLabel: `Employee Sale ${sale.saleNo} · ${employeeName}`,
                by,
            });
            // no stock check: like orders, stock may go below zero and the ledger shows it
            await applyStock(tx, items.map((i) => ({ productId: i.productId, productVariantId: i.productVariantId, delta: -i.quantity })));
            return sale.id;
        }, TX);

        const full = await prisma.employeeSale.findUnique({ where: { id }, include: { items: { orderBy: { id: "asc" } } } });
        return successResponse(res, `Employee sale ${full.saleNo} saved`, shape(full), 201);
    } catch (err) {
        return handle(res, err, "create employee sale");
    }
};

// POST /api/employee-sales/:id/cancel { reason? } — puts the stock back
const cancelEmployeeSale = async (req, res) => {
    try {
        const by = actorOf(req);
        const id = int(req.params.id);
        const reason = String(req.body?.reason || "").trim().slice(0, 300) || null;
        await prisma.$transaction(async (tx) => {
            const sale = await tx.employeeSale.findUnique({ where: { id }, include: { items: true } });
            if (!sale) fail(404, "Employee sale not found");
            if (sale.status === "CANCELLED") fail(409, `${sale.saleNo} is already cancelled`);
            // claim the row first so two clicks can never restore the stock twice
            const claimed = await tx.employeeSale.updateMany({
                where: { id, status: "COMPLETED" },
                data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: by, cancelReason: reason },
            });
            if (!claimed.count) fail(409, `${sale.saleNo} is already cancelled`);
            await setStockContext(tx, {
                type: "SALE_RESTORE",
                refType: "employee_sale",
                refId: id,
                refLabel: `Employee Sale ${sale.saleNo} cancelled · ${sale.employeeName}`,
                by,
            });
            await applyStock(tx, sale.items.map((i) => ({ productId: i.productId, productVariantId: i.productVariantId, delta: i.quantity })));
        }, TX);
        return successResponse(res, "Employee sale cancelled and stock restored", null);
    } catch (err) {
        return handle(res, err, "cancel employee sale");
    }
};

module.exports = { listEmployeeSales, createEmployeeSale, cancelEmployeeSale };
