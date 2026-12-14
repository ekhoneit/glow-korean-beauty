/**
 * Ads P&L (Marketing).
 *
 * A marketer enters the dollars spent on ads per product (daily by default, or a whole
 * week / month that is spread evenly over its days). The P&L puts that next to what the
 * store's own data says for the same days and products:
 *
 *   Leads            orders placed for the product (any status except Trash)
 *   Confirmed        orders the team confirmed (Confirmed and every later stage)
 *   Ad cost (BDT)    USD x the dollar rate of each entry
 *   Product cost     units x landed cost price (purchase cost incl. carriage, from Inventory)
 *   Sales            product price of confirmed orders, after their order discount share
 *   Delivery profit  delivery charge the customer pays - what the courier billed
 *                    (only parcels whose charge the courier has reported)
 *   Profit           sales + delivery profit - ad cost - product cost
 *   Order margin     sales + delivery profit - product cost (what the orders themselves earn)
 *   Cancel ratio     share of confirmed orders that come back from the courier (returns)
 *   Return loss      returned parcels x average courier charge (the courier bills them,
 *                    the customer pays no delivery charge)
 *   With cancel %    order margin x (100 - cancel ratio)% - return loss - ad cost
 *                    (a returned order earns nothing and its product goes back to stock,
 *                    but the ad money and the courier charge are spent anyway)
 *
 * Permissions:
 *   marketing.ad_spend_create  enter spend; sees and edits only own entries, no money results
 *   marketing.ad_spend_manage  sees, edits and deletes every entry
 *   marketing.pnl_view         the full P&L dashboard
 */
const prisma = require("../utils/db");
const { helpers } = require("./inventoryController");

const { nextNo, round2, num, int, fail, handle, bdStart, bdEnd, bdToday } = helpers;

const PERIODS = ["DAILY", "WEEKLY", "MONTHLY"];
const PLATFORMS = ["Facebook", "Instagram", "TikTok", "Google", "YouTube", "Other"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;
const DEFAULT_RATE = 130; // taka per dollar, filled in on the entry form

// statuses that mean the order was confirmed by the team (or got further)
const CONFIRMED = new Set(["Confirmed", "Processing", "ReadyToShip", "InCourier", "ShipLater", "Hold", "PreOrder", "Shipped", "Delivered", "Returned", "Missing", "Lost"]);
const isConfirmed = (o) => CONFIRMED.has(o.status) || (o.status === "Cancelled" && Boolean(o.shipment));

// ---- dates: entries are Bangladesh calendar days stored as UTC midnight (@db.Date)
const asDate = (d) => new Date(`${d}T00:00:00.000Z`);
const dayStr = (date) => new Date(date).toISOString().slice(0, 10);
const addDays = (d, n) => dayStr(asDate(d).getTime() + n * DAY);
const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / DAY) + 1;
const bdDayOf = (date) => new Date(new Date(date).getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const monthEnd = (d) => {
    const [y, m] = d.split("-").map(Number);
    return dayStr(Date.UTC(y, m, 0));
};

/** start / end of an entry from its period and chosen date */
function periodRange(period, date) {
    if (!DATE_RE.test(date || "")) fail(400, "Choose a date");
    if (period === "WEEKLY") return { start: date, end: addDays(date, 6) };
    if (period === "MONTHLY") {
        const start = `${date.slice(0, 7)}-01`;
        return { start, end: monthEnd(start) };
    }
    return { start: date, end: date };
}

async function whoIs(req) {
    const admin = await prisma.adminUser.findFirst({
        where: { authId: req.user?.id || "__none__" },
        select: { name: true, email: true, role: { select: { permissions: { select: { permission: { select: { slug: true } } } } } } },
    });
    const perms = new Set((admin?.role?.permissions || []).map((p) => p.permission.slug));
    return { name: admin?.name || req.user?.name || req.user?.email || "Admin", perms };
}
const seesAll = (perms) => perms.has("marketing.ad_spend_manage") || perms.has("marketing.pnl_view");

const firstImage = (images) => {
    const list = Array.isArray(images) ? images : [];
    const f = list[0];
    if (!f) return null;
    return typeof f === "string" ? f : f.url || f.secure_url || null;
};

const entryOut = (e) => ({
    id: e.id,
    entryNo: e.entryNo,
    productId: e.productId,
    productName: e.product?.productName || "",
    productImage: firstImage(e.product?.images),
    period: e.period,
    startDate: dayStr(e.startDate),
    endDate: dayStr(e.endDate),
    days: daysBetween(dayStr(e.startDate), dayStr(e.endDate)),
    platform: e.platform,
    usdAmount: num(e.usdAmount),
    usdRate: num(e.usdRate),
    bdtAmount: num(e.bdtAmount),
    note: e.note || "",
    createdBy: e.createdBy,
    updatedBy: e.updatedBy || null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    mine: undefined,
});

// ------------------------------------------------------------------ products for the picker
const listProducts = async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const products = await prisma.product.findMany({
            where: search ? { OR: [{ productName: { contains: search, mode: "insensitive" } }, { sku: { contains: search, mode: "insensitive" } }] } : {},
            select: { id: true, productName: true, sku: true, images: true, status: true },
            orderBy: [{ status: "desc" }, { productName: "asc" }],
            take: 500,
        });
        return res.json({ success: true, data: products.map((p) => ({ id: p.id, productName: p.productName, sku: p.sku || "", image: firstImage(p.images), active: p.status })) });
    } catch (err) {
        return handle(res, err, "marketing products");
    }
};

// ------------------------------------------------------------------ entries
const listEntries = async (req, res) => {
    try {
        const me = await whoIs(req);
        const all = seesAll(me.perms);
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : null;
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : null;
        const productId = int(req.query.productId);
        const where = {
            ...(all ? {} : { createdByAuthId: req.user?.id || "__none__" }),
            ...(productId ? { productId } : {}),
            ...(start ? { endDate: { gte: asDate(start) } } : {}),
            ...(end ? { startDate: { lte: asDate(end) } } : {}),
        };
        const [rows] = await Promise.all([
            prisma.adSpend.findMany({
                where,
                include: { product: { select: { productName: true, images: true } } },
                orderBy: [{ startDate: "desc" }, { id: "desc" }],
                take: 2000,
            }),
        ]);
        const data = rows.map((e) => ({ ...entryOut(e), mine: e.createdByAuthId === req.user?.id }));
        return res.json({
            success: true,
            data,
            totals: { entries: data.length, usd: round2(data.reduce((t, e) => t + e.usdAmount, 0)), bdt: round2(data.reduce((t, e) => t + e.bdtAmount, 0)) },
            meta: { seesAll: all, lastRate: DEFAULT_RATE, today: bdToday(), periods: PERIODS, platforms: PLATFORMS },
        });
    } catch (err) {
        return handle(res, err, "ad spend list");
    }
};

/** Read and check the body of a create / update */
async function readEntry(body, ignoreId) {
    const productId = int(body.productId);
    if (!productId) fail(400, "Choose a product");
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) fail(400, "That product does not exist");

    const period = PERIODS.includes(body.period) ? body.period : "DAILY";
    const { start, end } = periodRange(period, String(body.date || ""));
    if (start > bdToday()) fail(400, "The date can not be in the future");

    const platform = PLATFORMS.includes(body.platform) ? body.platform : "Facebook";
    const usdAmount = round2(num(body.usdAmount));
    if (!(usdAmount > 0)) fail(400, "Enter the dollar amount spent (more than 0)");
    if (usdAmount > 1000000) fail(400, "That dollar amount is too large");
    const usdRate = round2(num(body.usdRate));
    if (!(usdRate > 0) || usdRate > 1000) fail(400, "Enter the dollar rate in taka (for example 130)");

    // one entry per product, platform and day: a second one would count the money twice
    const clash = await prisma.adSpend.findFirst({
        where: {
            productId, platform,
            startDate: { lte: asDate(end) },
            endDate: { gte: asDate(start) },
            ...(ignoreId ? { id: { not: ignoreId } } : {}),
        },
        select: { entryNo: true, startDate: true, endDate: true, createdBy: true },
    });
    if (clash) {
        const s = dayStr(clash.startDate);
        const e = dayStr(clash.endDate);
        fail(409, `${platform} spend for this product is already entered for ${s === e ? s : `${s} to ${e}`} (${clash.entryNo} by ${clash.createdBy}). Edit that entry instead.`);
    }

    return {
        productId, period, platform, usdAmount, usdRate,
        bdtAmount: round2(usdAmount * usdRate),
        startDate: asDate(start), endDate: asDate(end),
        note: String(body.note || "").trim().slice(0, 300) || null,
    };
}

const createEntry = async (req, res) => {
    try {
        const me = await whoIs(req);
        const data = await readEntry(req.body || {});
        const entry = await prisma.$transaction(async (tx) => tx.adSpend.create({
            data: { ...data, entryNo: await nextNo(tx, "ADS"), createdBy: me.name, createdByAuthId: req.user?.id || null },
            include: { product: { select: { productName: true, images: true } } },
        }));
        return res.status(201).json({ success: true, message: "Ad spend saved", data: { ...entryOut(entry), mine: true } });
    } catch (err) {
        return handle(res, err, "ad spend create");
    }
};

async function editable(req, id) {
    const me = await whoIs(req);
    const entry = await prisma.adSpend.findUnique({ where: { id } });
    if (!entry) fail(404, "Entry not found");
    const own = entry.createdByAuthId && entry.createdByAuthId === req.user?.id;
    if (!own && !me.perms.has("marketing.ad_spend_manage")) fail(403, "You can change only the entries you made");
    return { me, entry };
}

const updateEntry = async (req, res) => {
    try {
        const id = int(req.params.id);
        const { me } = await editable(req, id);
        const data = await readEntry(req.body || {}, id);
        const entry = await prisma.adSpend.update({
            where: { id },
            data: { ...data, updatedBy: me.name },
            include: { product: { select: { productName: true, images: true } } },
        });
        return res.json({ success: true, message: "Ad spend updated", data: { ...entryOut(entry), mine: entry.createdByAuthId === req.user?.id } });
    } catch (err) {
        return handle(res, err, "ad spend update");
    }
};

const deleteEntry = async (req, res) => {
    try {
        const id = int(req.params.id);
        await editable(req, id);
        await prisma.adSpend.delete({ where: { id } });
        return res.json({ success: true, message: "Entry deleted" });
    } catch (err) {
        return handle(res, err, "ad spend delete");
    }
};

// ------------------------------------------------------------------ P&L
const blank = () => ({
    usd: 0, adBdt: 0, leads: 0, confirmed: 0, units: 0, sales: 0, productCost: 0,
    deliveryCharged: 0, courierCharge: 0, deliveryProfit: 0, deliveryKnown: 0, deliveryPending: 0,
    delivered: 0, returned: 0, shipped: 0, pending: 0, cancelled: 0, fake: 0,
});
const add = (a, b) => { for (const k of Object.keys(a)) a[k] += b[k] || 0; };

function finish(row, cancelRatio) {
    const r = { ...row };
    for (const k of ["usd", "adBdt", "sales", "productCost", "deliveryCharged", "courierCharge", "deliveryProfit"]) r[k] = round2(r[k]);
    r.totalCost = round2(r.adBdt + r.productCost);
    r.profit = round2(r.sales + r.deliveryProfit - r.totalCost);
    r.orderMargin = round2(r.sales + r.deliveryProfit - r.productCost);
    // average courier charge per parcel: the courier's own bills when known, else what customers were charged
    const avgCharge = r.deliveryKnown ? r.courierCharge / r.deliveryKnown : r.confirmed ? r.deliveryCharged / r.confirmed : 0;
    r.returnLoss = round2(r.confirmed * (cancelRatio / 100) * avgCharge);
    r.profitAfterCancel = round2(r.orderMargin * (1 - cancelRatio / 100) - r.returnLoss - r.adBdt);
    r.confirmRate = r.leads ? round2((r.confirmed / r.leads) * 100) : 0;
    r.perLeadUsd = r.leads ? round2(r.usd / r.leads) : null;
    r.perConfirmUsd = r.confirmed ? round2(r.usd / r.confirmed) : null;
    r.perOrderProfit = r.confirmed ? round2(r.profit / r.confirmed) : null;
    r.perOrderProfitAfterCancel = r.confirmed ? round2(r.profitAfterCancel / r.confirmed) : null;
    r.roas = r.adBdt ? round2(r.sales / r.adBdt) : null;
    r.returnRate = r.delivered + r.returned ? round2((r.returned / (r.delivered + r.returned)) * 100) : null;
    r.aov = r.confirmed ? round2(r.sales / r.confirmed) : null;
    r.margin = r.sales ? round2((r.profit / r.sales) * 100) : null;
    // the most ad money one confirmed order can carry before it makes a loss
    const rate = r.usd ? r.adBdt / r.usd : DEFAULT_RATE;
    r.marginPerOrder = r.confirmed ? round2(r.orderMargin / r.confirmed) : null;
    r.breakEvenCpaUsd = r.confirmed ? round2(r.orderMargin / r.confirmed / rate) : null;
    r.breakEvenRoas = r.orderMargin > 0 ? round2(r.sales / r.orderMargin) : null;
    return r;
}

const SHIPPED = new Set(["InCourier", "Shipped", "Delivered", "Returned", "Missing", "Lost"]);
const bdHourOf = (date) => new Date(new Date(date).getTime() + 6 * 3600 * 1000).getUTCHours();

async function computePnl({ start, end, cancelRatio, onlyProduct }) {
        const today = bdToday();

        // ---- ad spend, spread over its days, inside the range
        const spends = await prisma.adSpend.findMany({
            where: {
                startDate: { lte: asDate(end) },
                endDate: { gte: asDate(start) },
                ...(onlyProduct ? { productId: onlyProduct } : {}),
            },
            include: { product: { select: { productName: true, images: true, sku: true } } },
        });

        const days = [];
        for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
        const byDay = new Map(days.map((d) => [d, blank()]));
        const byProduct = new Map();
        const productInfo = new Map();
        const rowOf = (pid) => {
            if (!byProduct.has(pid)) byProduct.set(pid, blank());
            return byProduct.get(pid);
        };
        const platforms = new Map();

        for (const s of spends) {
            const s0 = dayStr(s.startDate);
            const s1 = dayStr(s.endDate);
            const n = daysBetween(s0, s1);
            const from = s0 > start ? s0 : start;
            const to = s1 < end ? s1 : end;
            const inside = daysBetween(from, to);
            const usd = (num(s.usdAmount) / n) * inside;
            const bdt = (num(s.bdtAmount) / n) * inside;
            productInfo.set(s.productId, { name: s.product?.productName || `#${s.productId}`, sku: s.product?.sku || "", image: firstImage(s.product?.images) });
            const p = rowOf(s.productId);
            p.usd += usd;
            p.adBdt += bdt;
            platforms.set(s.platform, round2((platforms.get(s.platform) || 0) + bdt));
            for (let d = from; d <= to; d = addDays(d, 1)) {
                const day = byDay.get(d);
                day.usd += num(s.usdAmount) / n;
                day.adBdt += num(s.bdtAmount) / n;
            }
        }

        const productIds = [...byProduct.keys()];
        let orders = [];
        if (productIds.length) {
            orders = await prisma.onlineOrder.findMany({
                where: {
                    orderDate: { gte: bdStart(start), lte: bdEnd(end) },
                    status: { not: "Trash" },
                    orderItems: { some: { productId: { in: productIds } } },
                },
                select: {
                    id: true, orderDate: true, status: true, discount: true, voucher_promo: true, shippingCost: true,
                    shipment: { select: { id: true, courierCharge: true, metadata: true } },
                    orderItems: {
                        select: {
                            productId: true, quantity: true, lineTotal: true,
                            product: { select: { costPrice: true } },
                            productVariant: { select: { costPrice: true } },
                        },
                    },
                },
            });
        }

        const scope = new Set(productIds);
        const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, leads: 0, confirmed: 0 }));
        for (const o of orders) {
            const day = byDay.get(bdDayOf(o.orderDate));
            const confirmed = isConfirmed(o);
            const hr = hours[bdHourOf(o.orderDate)];
            hr.leads += 1;
            if (confirmed) hr.confirmed += 1;
            const items = o.orderItems || [];
            const itemsValue = items.reduce((t, i) => t + num(i.lineTotal), 0);
            const orderDiscount = num(o.discount) + num(o.voucher_promo);
            const shipping = num(o.shippingCost);
            const info = o.shipment?.metadata?.chargeInfo || null;
            const charge = o.shipment && o.shipment.courierCharge !== null && ["courier", "manual", "booking"].includes(info?.source)
                ? num(o.shipment.courierCharge) : null;
            const delivered = o.status === "Delivered";
            const returned = o.status === "Returned" || (o.status === "Cancelled" && Boolean(o.shipment));

            // the order's value per advertised product (an order can hold more than one)
            const perProduct = new Map();
            for (const i of items) {
                if (!scope.has(i.productId)) continue;
                const cur = perProduct.get(i.productId) || { value: 0, qty: 0, cost: 0 };
                const unitCost = num(i.productVariant?.costPrice) || num(i.product?.costPrice);
                cur.value += num(i.lineTotal);
                cur.qty += int(i.quantity) || 0;
                cur.cost += unitCost * (int(i.quantity) || 0);
                perProduct.set(i.productId, cur);
            }

            for (const [pid, v] of perProduct) {
                const share = itemsValue > 0 ? v.value / itemsValue : 1 / Math.max(1, perProduct.size);
                const add1 = blank();
                add1.leads = 1;
                if (!confirmed) {
                    if (o.status === "Pending") add1.pending = 1;
                    else if (o.status === "Fake") add1.fake = 1;
                    else add1.cancelled = 1;
                }
                if (confirmed && (o.shipment || SHIPPED.has(o.status))) add1.shipped = 1;
                if (confirmed) {
                    add1.confirmed = 1;
                    add1.units = v.qty;
                    add1.sales = v.value - orderDiscount * share;
                    add1.productCost = v.cost;
                    add1.deliveryCharged = shipping * share;
                    if (charge !== null) {
                        add1.courierCharge = charge * share;
                        add1.deliveryProfit = (shipping - charge) * share;
                        add1.deliveryKnown = 1;
                    } else {
                        add1.deliveryPending = 1;
                    }
                    if (delivered) add1.delivered = 1;
                    if (returned) add1.returned = 1;
                }
                add(rowOf(pid), add1);
                if (day) add(day, add1);
            }
        }

        const products = [...byProduct.entries()]
            .map(([pid, row]) => ({ productId: pid, ...(productInfo.get(pid) || { name: `#${pid}` }), ...finish(row, cancelRatio) }))
            .sort((a, b) => b.adBdt - a.adBdt);
        const totalRow = blank();
        for (const r of byProduct.values()) add(totalRow, r);
        const series = days.map((d) => ({ date: d, ...finish(byDay.get(d), cancelRatio) }));

        return {
            range: { start, end, days: days.length },
            cancelRatio,
            totals: finish(totalRow, cancelRatio),
            products,
            series,
            hours,
            // finished days with no ad spend entered at all (marketer missed the entry?)
            missingDays: days.filter((d) => d < today && !(byDay.get(d).usd > 0)),
            platforms: [...platforms.entries()].map(([name, bdt]) => ({ name, bdt })).sort((a, b) => b.bdt - a.bdt),
            entries: spends.length,
        };
}

const getPnl = async (req, res) => {
    try {
        const today = bdToday();
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : today;
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : addDays(end, -6);
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 366) fail(400, "Choose at most one year");
        const askedRatio = num(req.query.cancelRatio ?? 0);
        const cancelRatio = Number.isFinite(askedRatio) ? Math.min(100, Math.max(0, askedRatio)) : 0;
        const onlyProduct = int(req.query.productId);

        // the same number of days just before, for the "vs previous period" change
        const len = daysBetween(start, end);
        const prevEnd = addDays(start, -1);
        const prevStart = addDays(prevEnd, -(len - 1));
        const [current, previous] = await Promise.all([
            computePnl({ start, end, cancelRatio, onlyProduct }),
            computePnl({ start: prevStart, end: prevEnd, cancelRatio, onlyProduct }),
        ]);
        return res.json({ success: true, data: { ...current, previous: { range: previous.range, totals: previous.totals, entries: previous.entries } } });
    } catch (err) {
        return handle(res, err, "ads pnl");
    }
};

// ------------------------------------------------------------------ who confirmed a product's leads
const VIA_LABEL = { ONLINE_ORDERS: "Online Orders", FOLLOW_UP: "Follow-up call" };

const getConfirmations = async (req, res) => {
    try {
        const productId = int(req.query.productId); // none = every product advertised in the range
        const today = bdToday();
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : today;
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : addDays(end, -6);
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 366) fail(400, "Choose at most one year");

        let product = null;
        let scope;
        if (productId) {
            product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, productName: true, sku: true, images: true } });
            if (!product) fail(404, "Product not found");
            scope = new Set([productId]);
        } else {
            const advertised = await prisma.adSpend.findMany({
                where: { startDate: { lte: asDate(end) }, endDate: { gte: asDate(start) } },
                select: { productId: true },
                distinct: ["productId"],
            });
            scope = new Set(advertised.map((a) => a.productId));
        }

        const orders = !scope.size ? [] : await prisma.onlineOrder.findMany({
            where: {
                orderDate: { gte: bdStart(start), lte: bdEnd(end) },
                status: { not: "Trash" },
                orderItems: { some: { productId: { in: [...scope] } } },
            },
            orderBy: { orderDate: "desc" },
            select: {
                id: true, orderNumber: true, orderDate: true, status: true, discount: true, voucher_promo: true,
                confirmedAt: true, confirmedBy: true, confirmedVia: true,
                customer: { select: { fullName: true, phone: true } },
                shipment: { select: { id: true } },
                orderItems: { select: { productId: true, quantity: true, lineTotal: true } },
            },
        });
        const ids = orders.map((o) => o.id);

        // follow-up calls on these orders: who confirmed (older orders) and how many calls each agent made
        const logs = ids.length
            ? await prisma.followUpLog.findMany({
                where: { followUpTask: { OR: [{ orderId: { in: ids } }, { convertedOrderId: { in: ids } }] } },
                select: { agentName: true, disposition: true, createdAt: true, followUpTask: { select: { orderId: true, convertedOrderId: true } } },
                orderBy: { createdAt: "asc" },
            })
            : [];
        const confirmLog = new Map();
        const calls = new Map();
        for (const l of logs) {
            const oid = l.followUpTask?.convertedOrderId || l.followUpTask?.orderId;
            calls.set(l.agentName, (calls.get(l.agentName) || 0) + 1);
            if (l.disposition === "Confirmed" && !confirmLog.has(oid)) confirmLog.set(oid, l);
        }

        const agents = new Map();
        const via = new Map();
        const totals = { leads: 0, confirmed: 0, pending: 0, cancelled: 0, fake: 0, recorded: 0, units: 0, sales: 0 };
        let hoursSum = 0;
        let hoursN = 0;
        const rows = orders.map((o) => {
            const items = o.orderItems || [];
            const itemsValue = items.reduce((t, i) => t + num(i.lineTotal), 0);
            const mine = items.filter((i) => scope.has(i.productId));
            const value = mine.reduce((t, i) => t + num(i.lineTotal), 0);
            const share = itemsValue > 0 ? value / itemsValue : 1;
            const qty = mine.reduce((t, i) => t + (int(i.quantity) || 0), 0);
            const sale = round2(value - (num(o.discount) + num(o.voucher_promo)) * share);
            const confirmed = isConfirmed(o);
            totals.leads += 1;

            let by = null;
            let at = null;
            let how = null;
            if (confirmed) {
                totals.confirmed += 1;
                totals.units += qty;
                totals.sales += sale;
                if (o.confirmedBy) {
                    by = o.confirmedBy; at = o.confirmedAt; how = VIA_LABEL[o.confirmedVia] || o.confirmedVia || "Online Orders";
                } else if (confirmLog.has(o.id)) {
                    const l = confirmLog.get(o.id);
                    by = l.agentName; at = l.createdAt; how = VIA_LABEL.FOLLOW_UP;
                }
                const key = by || "Not recorded";
                const a = agents.get(key) || { name: key, recorded: Boolean(by), confirmed: 0, units: 0, sales: 0, delivered: 0, returned: 0, calls: 0 };
                a.confirmed += 1;
                a.units += qty;
                a.sales += sale;
                if (o.status === "Delivered") a.delivered += 1;
                if (o.status === "Returned" || (o.status === "Cancelled" && o.shipment)) a.returned += 1;
                agents.set(key, a);
                via.set(how || "Not recorded", (via.get(how || "Not recorded") || 0) + 1);
                if (by) totals.recorded += 1;
                if (at) {
                    hoursSum += Math.max(0, (new Date(at) - new Date(o.orderDate)) / 3600000);
                    hoursN += 1;
                }
            } else if (o.status === "Pending") totals.pending += 1;
            else if (o.status === "Fake") totals.fake += 1;
            else totals.cancelled += 1;

            return {
                id: o.id, orderNumber: o.orderNumber, orderDate: o.orderDate, status: o.status, confirmed,
                customer: o.customer?.fullName || "", phone: o.customer?.phone || "",
                qty, sale, confirmedBy: by, confirmedAt: at, via: how,
                hoursToConfirm: at ? round2(Math.max(0, (new Date(at) - new Date(o.orderDate)) / 3600000)) : null,
            };
        });
        for (const [name, n] of calls) if (agents.has(name)) agents.get(name).calls = n;

        totals.sales = round2(totals.sales);
        totals.confirmRate = totals.leads ? round2((totals.confirmed / totals.leads) * 100) : 0;
        totals.avgHoursToConfirm = hoursN ? round2(hoursSum / hoursN) : null;

        return res.json({
            success: true,
            data: {
                product: product ? { id: product.id, name: product.productName, sku: product.sku || "", image: firstImage(product.images) } : null,
                products: scope.size,
                range: { start, end },
                totals,
                agents: [...agents.values()]
                    .map((a) => ({ ...a, sales: round2(a.sales), share: totals.confirmed ? round2((a.confirmed / totals.confirmed) * 100) : 0 }))
                    .sort((a, b) => Number(b.recorded) - Number(a.recorded) || b.confirmed - a.confirmed),
                via: [...via.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
                orders: rows,
            },
        });
    } catch (err) {
        return handle(res, err, "ads confirmations");
    }
};

// ------------------------------------------------------------------ marketer's own results (counts only, no taka)
// Leads and confirmations for the products the marketer advertised, next to the dollars they entered.
// Sales, costs and profit are never sent from here.
const getMyResults = async (req, res) => {
    try {
        const today = bdToday();
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : today;
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : addDays(end, -29);
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 366) fail(400, "Choose at most one year");
        const me = await whoIs(req);
        const all = seesAll(me.perms);
        const onlyProduct = int(req.query.productId);

        const spends = await prisma.adSpend.findMany({
            where: {
                startDate: { lte: asDate(end) },
                endDate: { gte: asDate(start) },
                ...(all ? {} : { createdByAuthId: req.user?.id || "__none__" }),
                ...(onlyProduct ? { productId: onlyProduct } : {}),
            },
            select: { productId: true, startDate: true, endDate: true, usdAmount: true, product: { select: { productName: true, images: true } } },
        });

        const days = [];
        for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
        const byDay = new Map(days.map((d) => [d, { date: d, usd: 0, leads: 0, confirmed: 0 }]));
        const rows = new Map();
        const rowOf = (pid, s) => {
            if (!rows.has(pid)) rows.set(pid, { productId: pid, name: s?.product?.productName || `#${pid}`, image: firstImage(s?.product?.images), usd: 0, leads: 0, confirmed: 0, pending: 0, cancelled: 0, fake: 0 });
            return rows.get(pid);
        };
        for (const s of spends) {
            const s0 = dayStr(s.startDate);
            const s1 = dayStr(s.endDate);
            const n = daysBetween(s0, s1);
            const from = s0 > start ? s0 : start;
            const to = s1 < end ? s1 : end;
            rowOf(s.productId, s).usd += (num(s.usdAmount) / n) * daysBetween(from, to);
            for (let d = from; d <= to; d = addDays(d, 1)) byDay.get(d).usd += num(s.usdAmount) / n;
        }

        const ids = [...rows.keys()];
        const orders = ids.length
            ? await prisma.onlineOrder.findMany({
                where: { orderDate: { gte: bdStart(start), lte: bdEnd(end) }, status: { not: "Trash" }, orderItems: { some: { productId: { in: ids } } } },
                select: { orderDate: true, status: true, shipment: { select: { id: true } }, orderItems: { select: { productId: true } } },
            })
            : [];
        for (const o of orders) {
            const confirmed = isConfirmed(o);
            const day = byDay.get(bdDayOf(o.orderDate));
            const seen = new Set();
            for (const i of o.orderItems) {
                if (!rows.has(i.productId) || seen.has(i.productId)) continue;
                seen.add(i.productId);
                const r = rows.get(i.productId);
                r.leads += 1;
                if (day) day.leads += 1;
                if (confirmed) {
                    r.confirmed += 1;
                    if (day) day.confirmed += 1;
                } else if (o.status === "Pending") r.pending += 1;
                else if (o.status === "Fake") r.fake += 1;
                else r.cancelled += 1;
            }
        }

        const shape = (r) => ({
            ...r,
            usd: round2(r.usd),
            confirmRate: r.leads ? round2((r.confirmed / r.leads) * 100) : 0,
            perLeadUsd: r.leads ? round2(r.usd / r.leads) : null,
            perConfirmUsd: r.confirmed ? round2(r.usd / r.confirmed) : null,
        });
        const products = [...rows.values()].map(shape).sort((a, b) => b.leads - a.leads || b.usd - a.usd);
        const totals = shape(products.reduce((t, r) => {
            for (const k of ["usd", "leads", "confirmed", "pending", "cancelled", "fake"]) t[k] += r[k];
            return t;
        }, { usd: 0, leads: 0, confirmed: 0, pending: 0, cancelled: 0, fake: 0 }));

        return res.json({
            success: true,
            data: {
                range: { start, end },
                mine: !all,
                totals,
                products,
                series: [...byDay.values()].map((d) => ({ ...d, usd: round2(d.usd) })),
            },
        });
    } catch (err) {
        return handle(res, err, "marketer results");
    }
};

module.exports = { listProducts, listEntries, createEntry, updateEntry, deleteEntry, getPnl, getConfirmations, getMyResults, _test: { periodRange, isConfirmed, finish, bdDayOf } };
