// ROI dashboard: live profit of the store's orders against its ad spend.
//
// Every number comes from saved data:
//   orders        OnlineOrders of the range (Bangladesh days), Trash left out
//   ad spend      whole-account Meta / Google spend saved day by day + manual Ad Spend entries (TikTok ...)
//   return ratio  ReturnRatioDay: an open order uses the ratio of the day it was placed (90 days behind it)
//   courier fee   the courier's real charge when known, else the average charge of the last 90 days
//
// Approved profit  = approved orders: delivered ones as they ended, returned / lost ones as their loss,
//                    open ones at the return ratio of their day; minus the ad spend.
// Requested profit = every requested order as if it were delivered, times (1 - cancel % of the range);
//                    minus the ad spend.
const prisma = require('../utils/db');
const adSync = require('./adSpendSync');
const returnRatios = require('./returnRatios');
const src = require('./orderSource');

const DAY = 86400000;
const asDate = (d) => new Date(`${d}T00:00:00.000Z`);
const addDays = (d, n) => new Date(asDate(d).getTime() + n * DAY).toISOString().slice(0, 10);
const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const bdDayOf = (date) => new Date(new Date(date).getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const bdStart = (d) => new Date(`${d}T00:00:00.000+06:00`);
const bdEnd = (d) => new Date(`${d}T23:59:59.999+06:00`);
const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pct = (a, b) => (b ? r2((a / b) * 100) : null);
const daysOf = (start, end) => { const out = []; for (let d = start; d <= end; d = addDays(d, 1)) out.push(d); return out; };

// what an order is right now, for this dashboard
const APPROVED = new Set(['Confirmed', 'Processing', 'ReadyToShip', 'InCourier', 'ShipLater', 'PreOrder', 'Shipped', 'Delivered', 'Returned', 'Missing', 'Lost']);
function stateOf(o) {
    if (o.status === 'Pending') return 'pending';
    if (o.status === 'Hold') return 'hold';
    if (o.status === 'Cancelled') return o.shipment ? 'approved' : 'cancelled'; // cancelled at the courier = a return
    if (o.status === 'Fake') return 'cancelled';
    if (APPROVED.has(o.status)) return 'approved';
    return 'cancelled';
}
const isReturned = (o) => o.status === 'Returned' || (o.status === 'Cancelled' && Boolean(o.shipment));
const knownCharge = (o) => {
    const info = o.shipment?.metadata?.chargeInfo || null;
    return o.shipment && o.shipment.courierCharge !== null && ['courier', 'manual', 'booking'].includes(info?.source) && num(o.shipment.courierCharge) > 0
        ? num(o.shipment.courierCharge) : null;
};
const firstImage = (images) => {
    if (!images) return null;
    const list = Array.isArray(images) ? images : typeof images === 'string' ? (() => { try { return JSON.parse(images); } catch { return [images]; } })() : [];
    const f = list[0];
    return typeof f === 'string' ? f : f?.url || f?.secure_url || null;
};
const variantLabel = (v) => {
    const a = v?.attributes;
    if (a && typeof a === 'object') {
        const vals = Array.isArray(a) ? a.map((x) => x?.value ?? x) : Object.values(a);
        const s = vals.filter((x) => x !== null && x !== undefined && String(x).trim()).join(' / ');
        if (s) return s;
    }
    return v?.sku || '';
};

// ---------------------------------------------------------------- short-lived cache
// the same range asked again within a minute (another staff member, auto refresh) is answered from memory
const memo = new Map();
async function cached(key, ttl, fn) {
    const hit = memo.get(key);
    if (hit && hit.until > Date.now()) return hit.promise;
    const promise = fn();
    memo.set(key, { until: Date.now() + ttl, promise });
    promise.catch(() => memo.delete(key));
    if (memo.size > 200) for (const [k, v] of memo) if (v.until < Date.now()) memo.delete(k);
    return promise;
}
const ttlFor = (end) => (end >= bdToday() ? 45 * 1000 : 10 * 60 * 1000);

// ---------------------------------------------------------------- settings
async function settings() {
    const row = await prisma.roiSetting.findUnique({ where: { id: 1 } });
    return { alertProfitPerPc: num(row?.alertProfitPerPc), targetMetric: row?.targetMetric === 'SALES' ? 'SALES' : 'PROFIT', updatedBy: row?.updatedBy || null, updatedAt: row?.updatedAt || null };
}
async function saveSettings({ alertProfitPerPc, targetMetric }, by) {
    const data = {};
    if (alertProfitPerPc !== undefined) {
        const v = Number(alertProfitPerPc);
        if (!Number.isFinite(v) || v < 0 || v > 1000000) throw Object.assign(new Error('Alert amount must be 0 or more'), { status: 400 });
        data.alertProfitPerPc = v;
    }
    if (targetMetric !== undefined) {
        if (!['PROFIT', 'SALES'].includes(targetMetric)) throw Object.assign(new Error('Target must count PROFIT or SALES'), { status: 400 });
        data.targetMetric = targetMetric;
    }
    await prisma.roiSetting.upsert({ where: { id: 1 }, update: { ...data, updatedBy: by }, create: { id: 1, ...data, updatedBy: by } });
    memo.clear();
    return settings();
}
async function targets() {
    const rows = await prisma.monthlyTarget.findMany({ orderBy: { month: 'desc' }, take: 24 });
    return rows.map((r) => ({ month: r.month, amount: num(r.amount), setBy: r.setBy, updatedAt: r.updatedAt }));
}
async function setTarget(month, amount, by) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) throw Object.assign(new Error('Month must look like 2026-12'), { status: 400 });
    const v = Number(amount);
    if (!Number.isFinite(v) || v < 0) throw Object.assign(new Error('Target must be 0 or more'), { status: 400 });
    if (v === 0) await prisma.monthlyTarget.deleteMany({ where: { month } });
    else await prisma.monthlyTarget.upsert({ where: { month }, update: { amount: v, setBy: by }, create: { month, amount: v, setBy: by } });
    memo.clear();
    return targets();
}

// ---------------------------------------------------------------- ad spend
/** spend of [start, end]: per platform and per day (whole accounts + manual entries) */
async function spendOf(start, end) {
    const [account, manual] = await Promise.all([adSync.accountDaily(start, end), adSync.manualDaily(start, end)]);
    const platforms = new Map();
    const days = new Map();
    const put = (platform, day, usd, bdt) => {
        const p = platforms.get(platform) || { platform, usd: 0, bdt: 0 };
        p.usd += usd; p.bdt += bdt;
        platforms.set(platform, p);
        const d = days.get(day) || { usd: 0, bdt: 0 };
        d.usd += usd; d.bdt += bdt;
        days.set(day, d);
    };
    const NAME = { META: 'Meta', GOOGLE: 'Google', TIKTOK: 'TikTok', Facebook: 'Meta', Instagram: 'Meta', YouTube: 'Google' };
    for (const a of account) put(NAME[a.platform] || a.platform, a.date, a.usd, a.bdt);
    for (const m of manual) put(NAME[m.platform] || m.platform, m.date, m.usd, m.bdt);
    const list = [...platforms.values()].map((p) => ({ ...p, usd: r2(p.usd), bdt: r2(p.bdt) })).sort((a, b) => b.usd - a.usd);
    return {
        usd: r2(list.reduce((t, p) => t + p.usd, 0)),
        bdt: r2(list.reduce((t, p) => t + p.bdt, 0)),
        platforms: list,
        days,
    };
}

// ---------------------------------------------------------------- the orders
/** average courier charge of the last 90 days of finished parcels, for parcels not billed yet */
async function avgCourierCharge(end) {
    const rows = await prisma.shipment.findMany({
        where: { courierCharge: { not: null, gt: 0 }, createdAt: { gte: bdStart(addDays(end, -89)), lte: bdEnd(end) } },
        select: { courierCharge: true, metadata: true },
        take: 5000,
    });
    const known = rows.filter((s) => ['courier', 'manual', 'booking'].includes(s.metadata?.chargeInfo?.source));
    return known.length ? known.reduce((t, s) => t + num(s.courierCharge), 0) / known.length : null;
}

const ORDER_SELECT = {
    id: true, orderDate: true, status: true, orderSource: true, discount: true, voucher_promo: true, shippingCost: true,
    shipment: { select: { id: true, courierCharge: true, metadata: true } },
    orderItems: {
        select: {
            productId: true, productVariantId: true, quantity: true, returnedQty: true, lineTotal: true,
            product: { select: { costPrice: true, productName: true, sku: true, images: true } },
            productVariant: { select: { costPrice: true, sku: true, attributes: true } },
        },
    },
};

/**
 * Every order of [start, end] split into its products, each part with:
 *   gross    profit if the order is delivered as it is (sale + delivery charge - courier fee - cost)
 *   expected for approved orders: what it ended as, or gross at its day's return ratio while still open
 */
async function orderParts(start, end, { productId = null } = {}) {
    const where = { orderDate: { gte: bdStart(start), lte: bdEnd(end) }, status: { not: 'Trash' } };
    if (productId) where.orderItems = { some: { productId } };
    const [orders, avgCharge] = await Promise.all([prisma.onlineOrder.findMany({ where, select: ORDER_SELECT }), avgCourierCharge(end)]);
    const productIds = [...new Set(orders.flatMap((o) => o.orderItems.map((i) => i.productId)).filter(Boolean))];
    const daily = await returnRatios.dailyRatios(start, end, productIds);

    const products = new Map();
    const parts = [];
    for (const o of orders) {
        const state = stateOf(o);
        const day = bdDayOf(o.orderDate);
        const items = o.orderItems || [];
        const itemsValue = items.reduce((t, i) => t + num(i.lineTotal), 0);
        const orderDiscount = num(o.discount) + num(o.voucher_promo);
        const shipping = num(o.shippingCost);
        const charge = knownCharge(o);
        const estCharge = charge !== null ? charge : avgCharge !== null ? avgCharge : shipping;
        const delivered = o.status === 'Delivered';
        const returned = isReturned(o);
        const lost = o.status === 'Missing' || o.status === 'Lost';
        const settlement = o.shipment?.metadata?.settlement || null;
        const returnFee = returned && settlement?.outcome === 'PAID_RETURN' ? num(settlement.collectedAmount) : 0;

        // group the order's lines per product (and per variant inside it)
        const per = new Map();
        for (const i of items) {
            if (!i.productId) continue;
            if (!products.has(i.productId)) products.set(i.productId, { name: i.product?.productName || `#${i.productId}`, sku: i.product?.sku || '', image: firstImage(i.product?.images) });
            const cur = per.get(i.productId) || { value: 0, soldValue: 0, qty: 0, cost: 0, soldCost: 0, variants: new Map() };
            const unitCost = num(i.productVariant?.costPrice) || num(i.product?.costPrice);
            const q = Number(i.quantity) || 0;
            const sold = Math.max(0, q - (Number(i.returnedQty) || 0));
            cur.value += num(i.lineTotal);
            cur.soldValue += q ? (num(i.lineTotal) * sold) / q : 0;
            cur.qty += q;
            cur.cost += unitCost * q;
            cur.soldCost += unitCost * sold;
            const vk = i.productVariantId || 0;
            const v = cur.variants.get(vk) || { variantId: vk || null, label: i.productVariant ? variantLabel(i.productVariant) : '', sku: i.productVariant?.sku || i.product?.sku || '', qty: 0, value: 0, cost: 0 };
            v.qty += q; v.value += num(i.lineTotal); v.cost += unitCost * q;
            cur.variants.set(vk, v);
            per.set(i.productId, cur);
        }

        for (const [pid, v] of per) {
            const share = itemsValue > 0 ? v.value / itemsValue : 1 / Math.max(1, per.size);
            const sale = v.value - orderDiscount * share;
            const ship = shipping * share;
            const ch = estCharge * share;
            const gross = sale + ship - ch - v.cost;
            let expected = null;
            let ratio = null;
            if (state === 'approved') {
                if (delivered) {
                    const soldSale = v.value ? sale * (v.soldValue / v.value) : 0;
                    expected = soldSale + ship - ch - v.soldCost;
                } else if (returned) expected = -(ch - returnFee * share);
                else if (lost) expected = -(v.cost + ch);
                else {
                    ratio = daily.on(pid, day).ratio;
                    expected = (1 - ratio) * gross - ratio * ch;
                }
            }
            parts.push({
                orderId: o.id, day, state, status: o.status, source: o.orderSource || null, productId: pid,
                qty: v.qty, sale, gross, expected, ratio, share, variants: [...v.variants.values()].map((x) => ({ ...x, gross: v.value ? gross * (x.value / v.value) : 0 })),
                finished: delivered || returned || lost,
            });
        }
        // an order with no product lines still counts as an order
        if (!per.size) parts.push({ orderId: o.id, day, state, status: o.status, source: o.orderSource || null, productId: null, qty: 0, sale: 0, gross: 0, expected: state === 'approved' ? 0 : null, share: 1, variants: [], finished: false });
    }
    return { parts, products, daily, avgCharge, orderCount: orders.length };
}

/** add the parts of each order up once per order (an order's share across its products adds to 1) */
function orderTotals(parts) {
    const t = { requested: 0, approved: 0, pending: 0, hold: 0, cancelled: 0, sales: 0, approvedSales: 0, gross: 0, approvedGross: 0, expected: 0, ratioSum: 0, ratioN: 0, pcs: 0, approvedPcs: 0 };
    const seen = new Set();
    for (const p of parts) {
        if (!seen.has(p.orderId)) {
            seen.add(p.orderId);
            t.requested += 1;
            t[p.state] += 1;
        }
        t.sales += p.sale;
        t.gross += p.gross;
        t.pcs += p.qty;
        if (p.state === 'approved') {
            t.approvedSales += p.sale;
            t.approvedGross += p.gross;
            t.expected += p.expected || 0;
            t.approvedPcs += p.qty;
            if (p.ratio !== null && p.ratio !== undefined) { t.ratioSum += p.ratio * p.share; t.ratioN += p.share; }
        }
    }
    return t;
}

// ---------------------------------------------------------------- summary
function profitBlock(t, spend, storeRatio) {
    const cancelRate = t.requested ? t.cancelled / t.requested : 0;
    const returnRate = t.ratioN ? t.ratioSum / t.ratioN : storeRatio;
    return {
        approved: {
            profit: r2(t.expected - spend.bdt),
            beforeAds: r2(t.expected),
            orders: t.approved,
            returnPct: r2(returnRate * 100),
        },
        requested: {
            profit: r2(t.gross * (1 - cancelRate) - spend.bdt),
            beforeAds: r2(t.gross * (1 - cancelRate)),
            orders: t.requested,
            cancelPct: r2(cancelRate * 100),
        },
        cancelRate,
    };
}

/** delivery and return % per source from the last 90 days of finished parcels */
async function sourceOutcomes(end) {
    const rows = await prisma.onlineOrder.groupBy({
        by: ['orderSource', 'status'],
        where: {
            orderDate: { gte: bdStart(addDays(end, -89)), lte: bdEnd(end) },
            OR: [{ status: { in: ['Delivered', 'Returned'] } }, { status: 'Cancelled', shipment: { isNot: null } }],
        },
        _count: { _all: true },
    });
    const out = new Map();
    for (const r of rows) {
        const k = r.orderSource || 'UNKNOWN';
        const x = out.get(k) || { delivered: 0, returned: 0 };
        x[r.status === 'Delivered' ? 'delivered' : 'returned'] += r._count._all;
        out.set(k, x);
    }
    return out;
}

/** product rows for the products table, top 10 and needs-attention */
function productRows(parts, info, spendByProduct, cancelRate) {
    const rows = new Map();
    for (const p of parts) {
        if (!p.productId) continue;
        const r = rows.get(p.productId) || { productId: p.productId, orders: new Set(), approvedOrders: new Set(), pcs: 0, approvedPcs: 0, gross: 0, approvedGross: 0, expected: 0 };
        r.orders.add(p.orderId);
        r.pcs += p.qty;
        r.gross += p.gross;
        if (p.state === 'approved') {
            r.approvedOrders.add(p.orderId);
            r.approvedPcs += p.qty;
            r.approvedGross += p.gross;
            r.expected += p.expected || 0;
        }
        rows.set(p.productId, r);
    }
    for (const [pid] of spendByProduct) if (!rows.has(pid)) rows.set(pid, { productId: pid, orders: new Set(), approvedOrders: new Set(), pcs: 0, approvedPcs: 0, gross: 0, approvedGross: 0, expected: 0 });

    return [...rows.values()].map((r) => {
        const ad = spendByProduct.get(r.productId) || { usd: 0, bdt: 0 };
        const meta = info.get(r.productId) || ad.info || { name: `#${r.productId}` };
        const keepPcs = r.pcs * (1 - cancelRate);
        const reqBefore = r.gross * (1 - cancelRate);
        const requested = {
            orders: r.orders.size,
            pcs: r.pcs,
            costPerOrderUsd: r.orders.size ? r2(ad.usd / r.orders.size) : null,
            profit: r2(reqBefore - ad.bdt),
            profitPerPc: keepPcs ? r2((reqBefore - ad.bdt) / keepPcs) : null,
            overallPerPc: r.pcs ? r2(r.gross / r.pcs) : null,
            adPerPc: keepPcs ? r2(ad.bdt / keepPcs) : null,
        };
        const approved = {
            orders: r.approvedOrders.size,
            pcs: r.approvedPcs,
            costPerOrderUsd: r.approvedOrders.size ? r2(ad.usd / r.approvedOrders.size) : null,
            profit: r2(r.expected - ad.bdt),
            profitPerPc: r.approvedPcs ? r2((r.expected - ad.bdt) / r.approvedPcs) : null,
            overallPerPc: r.approvedPcs ? r2(r.expected / r.approvedPcs) : null,
            adPerPc: r.approvedPcs ? r2(ad.bdt / r.approvedPcs) : null,
        };
        return { productId: r.productId, name: meta.name, sku: meta.sku || '', image: meta.image || null, spendUsd: r2(ad.usd), spendBdt: r2(ad.bdt), requested, approved };
    });
}

async function productSpendMap(start, end, productId = null) {
    const { rows } = await adSync.productSpend(start, end, { productId });
    const map = new Map();
    for (const s of rows) {
        const m = map.get(s.productId) || { usd: 0, bdt: 0, info: { name: s.product?.productName || `#${s.productId}`, sku: s.product?.sku || '', image: firstImage(s.product?.images) }, platforms: new Map() };
        m.usd += s.usd; m.bdt += s.bdt;
        m.platforms.set(s.platform, (m.platforms.get(s.platform) || 0) + s.usd);
        map.set(s.productId, m);
    }
    return map;
}

async function summary(start, end) {
    return cached(`sum|${start}|${end}`, ttlFor(end), async () => {
        const sync = await adSync.ensureSynced(start, end).catch((e) => ({ errors: [{ message: e.message }] }));
        const [{ parts, products, daily }, spend, spendByProduct, outcomes, cfg, status] = await Promise.all([
            orderParts(start, end),
            spendOf(start, end),
            productSpendMap(start, end),
            sourceOutcomes(end),
            settings(),
            adSync.syncStatus(),
        ]);
        const t = orderTotals(parts);
        const storeRatio = daily.store(end).ratio;
        const profit = profitBlock(t, spend, storeRatio);

        // orders by source
        const bySource = new Map();
        const seen = new Set();
        for (const p of parts) {
            if (seen.has(p.orderId)) continue;
            seen.add(p.orderId);
            const k = p.source || 'UNKNOWN';
            const s = bySource.get(k) || { source: k, orders: 0, pending: 0, hold: 0, approved: 0, cancelled: 0 };
            s.orders += 1;
            s[p.state] += 1;
            bySource.set(k, s);
        }
        const origins = [...bySource.values()].map((s) => {
            const o = outcomes.get(s.source) || { delivered: 0, returned: 0 };
            return {
                ...s,
                label: src.labelOf(s.source === 'UNKNOWN' ? null : s.source),
                approvalPct: pct(s.approved, s.orders),
                cancelPct: pct(s.cancelled, s.orders),
                deliveryPct: pct(o.delivered, o.delivered + o.returned),
                returnPct: pct(o.returned, o.delivered + o.returned),
                finishedParcels: o.delivered + o.returned,
            };
        }).sort((a, b) => b.orders - a.orders);
        const allOut = [...outcomes.values()].reduce((a, o) => ({ delivered: a.delivered + o.delivered, returned: a.returned + o.returned }), { delivered: 0, returned: 0 });

        const productList = productRows(parts, products, spendByProduct, profit.cancelRate);
        const alertAt = cfg.alertProfitPerPc;
        const attention = productList
            .filter((p) => p.spendUsd > 0 && p.requested.profitPerPc !== null && p.requested.profitPerPc < alertAt)
            .sort((a, b) => a.requested.profitPerPc - b.requested.profitPerPc)
            .map((p) => ({ productId: p.productId, name: p.name, profitPerPc: p.requested.profitPerPc, overallPerPc: p.requested.overallPerPc, spendUsd: p.spendUsd }));
        const noOrders = productList.filter((p) => p.spendUsd > 0 && !p.requested.orders).map((p) => ({ productId: p.productId, name: p.name, spendUsd: p.spendUsd }));

        return {
            range: { start, end, days: daysOf(start, end).length, today: bdToday() },
            profit: { approved: profit.approved, requested: profit.requested },
            orders: {
                requested: t.requested, approved: t.approved, pending: t.pending, hold: t.hold, cancelled: t.cancelled,
                approvalPct: pct(t.approved, t.requested), cancelPct: pct(t.cancelled, t.requested),
                pcs: t.pcs, approvedPcs: t.approvedPcs, sales: r2(t.sales), approvedSales: r2(t.approvedSales),
            },
            cost: {
                perApprovedUsd: t.approved ? r2(spend.usd / t.approved) : null,
                perApprovedBdt: t.approved ? r2(spend.bdt / t.approved) : null,
                perRequestedUsd: t.requested ? r2(spend.usd / t.requested) : null,
                perRequestedBdt: t.requested ? r2(spend.bdt / t.requested) : null,
            },
            spend: { usd: spend.usd, bdt: spend.bdt, rate: spend.usd ? r2(spend.bdt / spend.usd) : null, platforms: spend.platforms },
            origins,
            originTotals: { deliveryPct: pct(allOut.delivered, allOut.delivered + allOut.returned), returnPct: pct(allOut.returned, allOut.delivered + allOut.returned) },
            products: productList,
            attention: { alertProfitPerPc: alertAt, products: attention, noOrders },
            returnWindowDays: daily.window,
            sync: { status, errors: sync.errors || [] },
            computedAt: new Date().toISOString(),
        };
    });
}

// ---------------------------------------------------------------- month
async function month(ym) {
    const today = bdToday();
    const m = /^\d{4}-\d{2}$/.test(ym || '') ? ym : today.slice(0, 7);
    const first = `${m}-01`;
    const last = (() => { const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)); return d.toISOString().slice(0, 10); })();
    const until = last < today ? last : today;
    return cached(`month|${m}`, ttlFor(until), async () => {
        const cfg = await settings();
        const target = await prisma.monthlyTarget.findUnique({ where: { month: m } });
        const days = daysOf(first, last);
        const empty = { m, first, last, days: days.length, target: num(target?.amount), metric: cfg.targetMetric };
        if (first > today) return { ...empty, achieved: 0, rows: days.map((d) => ({ date: d, future: true })), forecastPerDay: null, willReach: null, needPerDay: null, daysLeft: days.length, last7: null };

        await adSync.ensureSynced(first, until).catch(() => null);
        const [{ parts, daily }, spend] = await Promise.all([orderParts(first, until), spendOf(first, until)]);
        const perDay = new Map(days.map((d) => [d, { expected: 0, approvedSales: 0, gross: 0, sales: 0, requested: new Set(), approved: new Set(), cancelled: new Set() }]));
        for (const p of parts) {
            const x = perDay.get(p.day);
            if (!x) continue;
            x.requested.add(p.orderId);
            x.gross += p.gross;
            x.sales += p.sale;
            if (p.state === 'approved') { x.approved.add(p.orderId); x.expected += p.expected || 0; x.approvedSales += p.sale; }
            if (p.state === 'cancelled') x.cancelled.add(p.orderId);
        }
        const perTarget = days.length ? num(target?.amount) / days.length : 0;
        const rows = days.map((d) => {
            if (d > today) return { date: d, future: true, target: r2(perTarget) };
            const x = perDay.get(d);
            const ad = spend.days.get(d) || { usd: 0, bdt: 0 };
            const approvedProfit = x.expected - ad.bdt;
            const achieved = cfg.targetMetric === 'SALES' ? x.approvedSales : approvedProfit;
            return {
                date: d,
                target: r2(perTarget),
                achieved: r2(achieved),
                pct: perTarget ? r2((achieved / perTarget) * 100) : null,
                approvedProfit: r2(approvedProfit),
                approvedSales: r2(x.approvedSales),
                adUsd: r2(ad.usd),
                adBdt: r2(ad.bdt),
                requested: x.requested.size,
                approved: x.approved.size,
                returnPct: r2(daily.store(d).ratio * 100),
                today: d === today,
            };
        });
        const done = rows.filter((r) => !r.future);
        const achieved = r2(done.reduce((t, r) => t + r.achieved, 0));
        // pace: the last 7 full days (today is still running)
        const full = done.filter((r) => r.date < today);
        const last7 = full.slice(-7);
        const forecastPerDay = last7.length ? r2(last7.reduce((t, r) => t + r.achieved, 0) / last7.length) : null;
        const daysLeft = days.filter((d) => d > today).length;
        const todayRow = rows.find((r) => r.today);
        const willReach = forecastPerDay !== null ? r2(achieved + forecastPerDay * daysLeft + (todayRow ? Math.max(0, forecastPerDay - todayRow.achieved) : 0)) : null;
        const left = Math.max(0, num(target?.amount) - achieved);
        return {
            ...empty,
            achieved,
            achievedPct: num(target?.amount) ? r2((achieved / num(target.amount)) * 100) : null,
            left: r2(left),
            perDayTarget: r2(perTarget),
            todayAchieved: todayRow ? todayRow.achieved : null,
            forecastPerDay,
            forecastDays: last7.length,
            willReach,
            willReachPct: num(target?.amount) && willReach !== null ? r2((willReach / num(target.amount)) * 100) : null,
            needPerDay: daysLeft ? r2(left / daysLeft) : null,
            daysLeft,
            rows,
            adUsd: spend.usd,
            adBdt: spend.bdt,
        };
    });
}

// ---------------------------------------------------------------- one product
async function product(productId, start, end) {
    const pid = Number(productId);
    if (!Number.isInteger(pid) || pid <= 0) throw Object.assign(new Error('Wrong product'), { status: 400 });
    return cached(`prod|${pid}|${start}|${end}`, ttlFor(end), async () => {
        await adSync.ensureSynced(start, end).catch(() => null);
        const [{ parts, products, daily }, spendByProduct, links, p] = await Promise.all([
            orderParts(start, end, { productId: pid }),
            productSpendMap(start, end, pid),
            prisma.adCampaignLink.findMany({ where: { productId: pid } }),
            prisma.product.findUnique({ where: { id: pid }, select: { id: true, productName: true, sku: true, images: true } }),
        ]);
        if (!p) throw Object.assign(new Error('Product not found'), { status: 404 });
        const mine = parts.filter((x) => x.productId === pid);
        const all = orderTotals(parts);
        const cancelRate = all.requested ? all.cancelled / all.requested : 0;
        const row = productRows(mine, products, spendByProduct, cancelRate).find((r) => r.productId === pid) || null;

        const pcs = { total: 0, approved: 0, pending: 0, hold: 0, cancelled: 0 };
        const bySource = new Map();
        const variants = new Map();
        for (const x of mine) {
            pcs.total += x.qty;
            pcs[x.state] += x.qty;
            const k = x.source || 'UNKNOWN';
            const s = bySource.get(k) || { source: k, label: src.labelOf(x.source), orders: 0, pcs: 0 };
            s.orders += 1; s.pcs += x.qty;
            bySource.set(k, s);
            for (const v of x.variants) {
                const key = v.variantId || 0;
                const r = variants.get(key) || { variantId: v.variantId, label: v.label || 'Default', sku: v.sku, requested: 0, approved: 0, approvedGross: 0 };
                r.requested += v.qty;
                if (x.state === 'approved') { r.approved += v.qty; r.approvedGross += v.gross; }
                variants.set(key, r);
            }
        }
        const adPcs = [...bySource.values()].filter((s) => src.PAID.has(s.source)).reduce((t, s) => t + s.pcs, 0);
        const ad = spendByProduct.get(pid) || { usd: 0, bdt: 0, platforms: new Map() };

        return {
            product: { id: p.id, name: p.productName, sku: p.sku, image: firstImage(p.images) },
            range: { start, end },
            row,
            pcs,
            withAds: { pcs: adPcs, costPerPcUsd: adPcs ? r2(ad.usd / adPcs) : null },
            sources: [...bySource.values()].sort((a, b) => b.pcs - a.pcs),
            variants: [...variants.values()].map((v) => ({ ...v, profitPerPc: v.approved ? r2(v.approvedGross / v.approved) : null, profit: r2(v.approvedGross) })).sort((a, b) => b.requested - a.requested),
            spend: { usd: r2(ad.usd), bdt: r2(ad.bdt), platforms: [...ad.platforms.entries()].map(([platform, usd]) => ({ platform, usd: r2(usd) })) },
            links: links.map((l) => ({ platform: l.platform, campaignId: l.campaignId, campaignName: l.campaignName })),
            returnPct: r2(daily.on(pid, end).ratio * 100),
        };
    });
}


// ---------------------------------------------------------------- ad budgets (live from Meta / Google)
/**
 * Campaigns that are running or spent in the range: daily budget (CBO = the campaign budget,
 * ABO = its running ad sets added up), spend, results, and the products each one is linked to.
 * Google reports through Analytics, which gives cost and site results but no budgets.
 */
async function budget(start, end) {
    return cached(`budget|${start}|${end}`, ttlFor(end), async () => {
        const metaAds = require("./metaAds");
        const googleAds = require("./googleAdsReport");
        const links = await prisma.adCampaignLink.findMany({ include: { product: { select: { id: true, productName: true } } } });
        const linkMap = new Map();
        for (const l of links) {
            const k = `${l.platform}|${l.campaignId}`;
            if (!linkMap.has(k)) linkMap.set(k, []);
            linkMap.get(k).push({ productId: l.productId, name: l.product?.productName || `#${l.productId}` });
        }
        const errors = [];
        // a platform that is simply not connected is not an error
        const quiet = (e) => e?.notConnected || /not connected/i.test(e?.message || "");
        const tiktokAds = require("./tiktokAds");
        const tiktokOn = await tiktokAds.connected();
        const [meta, adsets, google, tiktok] = await Promise.all([
            metaAds.overview({ start, end }).catch((e) => { if (!quiet(e)) errors.push({ platform: "Meta", message: e.message }); return null; }),
            metaAds.breakdown({ level: "adset", start, end }).catch(() => null),
            googleAds.overview({ start, end }).catch((e) => { if (!quiet(e)) errors.push({ platform: "Google", message: e.message }); return null; }),
            tiktokOn ? tiktokAds.campaigns(start, end).catch((e) => { errors.push({ platform: "TikTok", message: e.message }); return null; }) : null,
        ]);
        const adsetsOf = new Map();
        for (const a of adsets?.items || []) {
            if (!adsetsOf.has(a.campaignId)) adsetsOf.set(a.campaignId, []);
            adsetsOf.get(a.campaignId).push(a);
        }
        const campaigns = [];
        for (const c of meta?.campaigns || []) {
            if (c.unlisted) continue;
            const sets = adsetsOf.get(c.id) || [];
            const runningSets = sets.filter((a) => a.statusGroup === "active");
            const abo = !c.dailyBudget && !c.lifetimeBudget;
            const daily = c.dailyBudget || (abo ? runningSets.reduce((t, a) => t + (a.dailyBudget || 0), 0) || null : null);
            campaigns.push({
                platform: "Meta", id: c.id, name: c.name, status: c.statusGroup, budgetType: abo ? "ABO" : "CBO",
                dailyBudget: daily !== null ? r2(daily) : null, lifetimeBudget: c.lifetimeBudget || null,
                adsets: sets.length, runningAdsets: runningSets.length,
                spend: r2(c.spend), results: c.result?.count || 0, resultType: c.result?.type || "", costPerResult: c.result?.cost || null,
                products: linkMap.get(`META|${c.id}`) || [],
            });
        }
        for (const c of google?.campaigns || []) {
            campaigns.push({
                platform: "Google", id: c.id, name: c.name, status: c.cost > 0 ? "active" : "other", budgetType: null,
                dailyBudget: null, lifetimeBudget: null, spend: r2(c.cost), results: c.purchases || c.keyEvents || 0,
                resultType: c.purchases ? "Purchases" : "Key events", costPerResult: (c.purchases || c.keyEvents) ? r2(c.cost / (c.purchases || c.keyEvents)) : null,
                products: linkMap.get(`GOOGLE|${c.id}`) || [],
            });
        }
        for (const c of tiktok?.campaigns || []) {
            if (c.status !== "active" && !c.spend) continue;
            campaigns.push({ platform: "TikTok", ...c, products: linkMap.get(`TIKTOK|${c.id}`) || [] });
        }
        const running = campaigns.filter((c) => c.status === "active" && c.dailyBudget);
        const perPlatform = {};
        for (const c of running) perPlatform[c.platform] = r2((perPlatform[c.platform] || 0) + c.dailyBudget);
        return {
            range: { start, end },
            currency: meta?.account?.currency || google?.currency || "USD",
            dailyBudget: r2(running.reduce((t, c) => t + c.dailyBudget, 0)),
            perPlatform,
            runningCampaigns: campaigns.filter((c) => c.status === "active").length,
            campaigns: campaigns.sort((a, b) => b.spend - a.spend || (b.dailyBudget || 0) - (a.dailyBudget || 0)),
            errors,
            fetchedAt: new Date().toISOString(),
        };
    });
}

module.exports = { budget, summary, month, product, settings, saveSettings, targets, setTarget, spendOf, _internal: { stateOf, orderParts, orderTotals } };
