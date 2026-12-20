// Return ratio, kept day by day in the database (ReturnRatioDay).
// A row = the parcels of the orders placed on one Bangladesh day that have finished: delivered or came back,
// per product (productId 0 = the whole store). Late results (a parcel returned a week later) update the
// order's own day, so every day keeps its true ratio.
//   ratio of a day      = returned / (delivered + returned) of that day
//   ratio of a range    = the days of the range added up
//   ratio used on a day = the 90 days up to that day (the product's own when it has enough parcels,
//                         else the whole store's) — it changes from day to day as results come in
const prisma = require('../utils/db');

const DAY = 86400000;
const WINDOW = 90; // days behind a day's working ratio
const MIN_PARCELS = 5; // fewer finished parcels than this: the product uses the store's ratio
const FRESH_MS = 10 * 60 * 1000; // recent days are rebuilt at most every 10 minutes
const RECENT = 120; // days that can still change (parcels finishing late)

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const bdDayOf = (date) => new Date(new Date(date).getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const bdStart = (d) => new Date(`${d}T00:00:00.000+06:00`);
const bdEnd = (d) => new Date(`${d}T23:59:59.999+06:00`);
const isReturned = (o) => o.status === 'Returned' || (o.status === 'Cancelled' && Boolean(o.shipment));
const pct = (x) => (x.delivered + x.returned ? Math.round((x.returned / (x.delivered + x.returned)) * 10000) / 100 : null);

/** count the finished parcels of [from, to] again and replace those days' rows */
async function rebuild(from, to) {
    const orders = await prisma.onlineOrder.findMany({
        where: {
            orderDate: { gte: bdStart(from), lte: bdEnd(to) },
            OR: [{ status: { in: ['Delivered', 'Returned'] } }, { status: 'Cancelled', shipment: { isNot: null } }],
        },
        select: { orderDate: true, status: true, shipment: { select: { id: true } }, orderItems: { select: { productId: true } } },
    });
    const rows = new Map(); // "day|productId" -> counts
    const bump = (day, pid, key) => {
        const k = `${day}|${pid}`;
        if (!rows.has(k)) rows.set(k, { day, productId: pid, delivered: 0, returned: 0 });
        rows.get(k)[key] += 1;
    };
    for (const o of orders) {
        const day = bdDayOf(o.orderDate);
        const key = isReturned(o) ? 'returned' : 'delivered';
        bump(day, 0, key);
        for (const pid of new Set(o.orderItems.map((i) => i.productId).filter(Boolean))) bump(day, pid, key);
    }
    await prisma.$transaction([
        prisma.returnRatioDay.deleteMany({ where: { day: { gte: from, lte: to } } }),
        prisma.returnRatioDay.createMany({ data: [...rows.values()] }),
    ]);
    return rows.size;
}

let recentAt = 0;
let recentRun = null;
const builtOld = new Set(); // older months already counted by this server

/** make sure the rows for [from, to] are up to date (recent days every 10 minutes, older days once) */
async function ensure(from, to) {
    const today = bdToday();
    const recentFrom = addDays(today, -(RECENT - 1));
    if (to >= recentFrom && Date.now() - recentAt > FRESH_MS) {
        if (!recentRun) {
            recentRun = rebuild(recentFrom, today)
                .then(() => { recentAt = Date.now(); })
                .finally(() => { recentRun = null; });
        }
        await recentRun;
    }
    if (from < recentFrom) {
        // older days rarely change: count each month once per server start
        for (let d = from.slice(0, 7); d <= addDays(recentFrom, -1).slice(0, 7); ) {
            if (!builtOld.has(d)) {
                const mStart = `${d}-01`;
                const next = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 1)).toISOString().slice(0, 10);
                const mEnd = addDays(next, -1) < recentFrom ? addDays(next, -1) : addDays(recentFrom, -1);
                await rebuild(mStart, mEnd);
                builtOld.add(d);
            }
            d = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 1)).toISOString().slice(0, 7);
        }
    }
}

/**
 * Working ratio for every day of [start, end] and every product asked for.
 * returns { on(productId, day) -> { ratio (0..1), source: 'product'|'store', delivered, returned } , store(day) }
 */
async function dailyRatios(start, end, productIds = []) {
    const from = addDays(start, -(WINDOW - 1));
    await ensure(from, end);
    const ids = [0, ...new Set(productIds.filter(Boolean))];
    const rows = await prisma.returnRatioDay.findMany({ where: { day: { gte: from, lte: end }, productId: { in: ids } } });
    // per product: day -> counts
    const byPid = new Map(ids.map((id) => [id, new Map()]));
    for (const r of rows) byPid.get(r.productId)?.set(r.day, r);

    const cache = new Map();
    const windowOf = (pid, day) => {
        const k = `${pid}|${day}`;
        if (cache.has(k)) return cache.get(k);
        const m = byPid.get(pid) || new Map();
        const x = { delivered: 0, returned: 0 };
        for (let d = addDays(day, -(WINDOW - 1)); d <= day; d = addDays(d, 1)) {
            const r = m.get(d);
            if (r) { x.delivered += r.delivered; x.returned += r.returned; }
        }
        cache.set(k, x);
        return x;
    };
    const ratioOf = (x) => (x.delivered + x.returned ? x.returned / (x.delivered + x.returned) : 0);
    const store = (day) => {
        const x = windowOf(0, day);
        return { ...x, ratio: ratioOf(x), source: 'store' };
    };
    const on = (pid, day) => {
        const own = windowOf(pid, day);
        if (own.delivered + own.returned >= MIN_PARCELS) return { ...own, ratio: ratioOf(own), source: 'product' };
        return store(day);
    };
    return { on, store, window: WINDOW, minParcels: MIN_PARCELS };
}

/**
 * Report: day by day and product by product for [start, end] (rows saved in the database).
 */
async function report(start, end) {
    await ensure(start, end);
    const rows = await prisma.returnRatioDay.findMany({ where: { day: { gte: start, lte: end } }, orderBy: { day: 'asc' } });
    const days = new Map();
    const products = new Map();
    const total = { delivered: 0, returned: 0 };
    for (const r of rows) {
        if (r.productId === 0) {
            days.set(r.day, { day: r.day, delivered: r.delivered, returned: r.returned });
            total.delivered += r.delivered;
            total.returned += r.returned;
        } else {
            const p = products.get(r.productId) || { productId: r.productId, delivered: 0, returned: 0 };
            p.delivered += r.delivered;
            p.returned += r.returned;
            products.set(r.productId, p);
        }
    }
    const info = await prisma.product.findMany({
        where: { id: { in: [...products.keys()] } },
        select: { id: true, productName: true, sku: true, images: true },
    });
    const byId = new Map(info.map((p) => [p.id, p]));
    const dayList = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
        const x = days.get(d) || { day: d, delivered: 0, returned: 0 };
        dayList.push({ ...x, finished: x.delivered + x.returned, ratio: pct(x) });
    }
    const productList = [...products.values()]
        .map((x) => {
            const p = byId.get(x.productId);
            const img = Array.isArray(p?.images) ? p.images[0] : null;
            return { ...x, name: p?.productName || `#${x.productId}`, sku: p?.sku || '', image: typeof img === 'string' ? img : img?.url || null, finished: x.delivered + x.returned, ratio: pct(x) };
        })
        .sort((a, b) => b.finished - a.finished || (b.ratio || 0) - (a.ratio || 0));
    return {
        range: { start, end },
        total: { ...total, finished: total.delivered + total.returned, ratio: pct(total) },
        days: dayList,
        products: productList,
        updatedAt: recentAt ? new Date(recentAt).toISOString() : null,
    };
}

module.exports = { ISO, rebuild, ensure, dailyRatios, report, bdDayOf, WINDOW, MIN_PARCELS };
