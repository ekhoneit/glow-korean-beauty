/**
 * Courier fraud check: a phone number's delivery history across Bangladeshi couriers.
 *
 * Uses the courier API settings from the admin panel (Courier -> Courier Setup), no merchant
 * website login:
 *   Steadfast  GET  {baseUrl}/fraud_check/score/{phone}        Api-Key + Secret-Key headers
 *   Pathao     POST https://merchant.pathao.com/api/v1/user/success   bearer token from the
 *              Pathao API (client id / secret / merchant email / password, Live mode)
 * Every set-up courier is asked in parallel; the combined result is cached in the database and
 * the store's own order history and fake reports are added on top.
 *
 * Env (optional):
 *   FRAUD_CHECK_CACHE_HOURS   how long a result is reused (default 12)
 *   FRAUD_CHECK_MOCK_URL      testing only: send every courier call to this server instead
 */
const axios = require('axios');
const prisma = require('../../utils/db');
const courierConfig = require('./courierConfig');

const TIMEOUT = 15000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheHours = () => Math.max(0, Number(process.env.FRAUD_CHECK_CACHE_HOURS ?? 12));
const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

// Testing hook: https://merchant.pathao.com/api/v1/user/success -> <mock>/pathao/api/v1/user/success
const url = (courier, real) => {
    const mock = process.env.FRAUD_CHECK_MOCK_URL;
    if (!mock) return real;
    const u = new URL(real);
    return `${mock.replace(/\/$/, '')}/${courier}${u.pathname}${u.search}`;
};

/** 11-digit local mobile number (01XXXXXXXXX) or '' when invalid */
function normalizePhone(phone) {
    let d = String(phone || '').replace(/\D/g, '');
    if (d.startsWith('880')) d = d.slice(2);
    else if (d.startsWith('88') && d.length === 13) d = d.slice(2);
    if (d.length === 10 && d.startsWith('1')) d = '0' + d;
    return /^01[3-9]\d{8}$/.test(d) ? d : '';
}

const ratioOf = (delivered, total) => (total > 0 ? Math.round((delivered / total) * 1000) / 10 : null);
const row = (delivered, cancelled) => {
    delivered = Math.max(0, Number(delivered) || 0);
    cancelled = Math.max(0, Number(cancelled) || 0);
    const total = delivered + cancelled;
    return { total, delivered, cancelled, ratio: ratioOf(delivered, total) };
};

// ---------------------------------------------------------------- couriers
// check(phone) -> { total, delivered, cancelled, ratio, ... }
// total / delivered / cancelled are null when the courier gives only a percentage.
const LIMIT_PAUSE_MS = 30 * 60 * 1000;
let steadfastLimitUntil = 0;

const COURIERS = [
    {
        key: 'steadfast',
        name: 'Steadfast',
        /*
         * GET /fraud_check/score/{phone}. From the Steadfast docs:
         *  - delivery_ratio / cancellation_ratio: whole percents of FINISHED parcels; null (not 0)
         *    when nothing has finished for the number -> no record, never a clean record.
         *  - delivered_count / cancelled_count: exact counts, but null ("not shown") unless the
         *    store books regularly -> then only the ratio and volume_range ("7", "10+", "50+") exist.
         *  - total_reports / fraud_categories: what other merchants reported.
         *  - score / level are retired (always null).
         *  - 429: the per-merchant limit (about 4 checks per parcel booked on the busiest day of
         *    the last week, plus 10) is used up -> pause Steadfast checks for a while.
         */
        async check(phone) {
            if (Date.now() < steadfastLimitUntil) {
                const at = new Date(steadfastLimitUntil).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' });
                throw new Error(`Steadfast fraud-check limit is used up; checking again after ${at}`);
            }
            const steadfast = require('./index').getCourierService('STEADFAST');
            let d;
            try {
                d = await steadfast.fraudScore(phone);
            } catch (e) {
                if (e.status === 429) steadfastLimitUntil = Date.now() + LIMIT_PAUSE_MS;
                throw e;
            }
            const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
            const delivered = num(d.delivered_count);
            const cancelled = num(d.cancelled_count);
            const ratio = num(d.delivery_ratio);
            let base;
            if (delivered !== null && cancelled !== null) base = row(delivered, cancelled);
            else if (ratio === null) base = { total: 0, delivered: 0, cancelled: 0, ratio: null }; // nothing finished yet
            else base = { total: null, delivered: null, cancelled: null, ratio };                  // counts not shown
            const categories = d.fraud_categories && typeof d.fraud_categories === 'object' && !Array.isArray(d.fraud_categories) ? d.fraud_categories : {};
            return {
                ...base,
                cancelRatio: num(d.cancellation_ratio),
                volume: d.volume_range ?? null,
                reports: Number(d.total_reports) || 0,
                categories,
            };
        },
    },
    {
        key: 'pathao',
        name: 'Pathao',
        async check(phone) {
            if ((courierConfig.get('pathao').baseUrl || '').replace(/\/$/, '') !== courierConfig.PATHAO_LIVE && !process.env.FRAUD_CHECK_MOCK_URL) {
                throw new Error('Needs Pathao in Live mode (Courier Setup)');
            }
            const pathao = require('./index').getCourierService('PATHAO');
            const ask = async () => {
                const token = await pathao._getAccessToken();
                return axios.post(url('pathao', 'https://merchant.pathao.com/api/v1/user/success'), { phone }, {
                    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
                    validateStatus: (s) => s < 500, timeout: TIMEOUT,
                });
            };
            let res = await ask();
            if (res.status === 401) {
                pathao._accessToken = null; // token expired early: get a new one once
                res = await ask();
            }
            if (res.status === 401 || res.status === 403) throw new Error('Pathao did not accept the API token');
            if (res.status === 429) throw new Error('Too many checks, try again in a minute');
            const c = res.data?.data?.customer;
            if (!c) throw new Error(res.data?.message || `Unexpected response (${res.status})`);
            const total = Number(c.total_delivery) || 0;
            const delivered = Number(c.successful_delivery) || 0;
            return { ...row(delivered, total - delivered), rating: res.data?.data?.customer_rating || null };
        },
    },
];

const configuredKeys = () => COURIERS.filter((c) => courierConfig.isConfigured(c.key)).map((c) => c.key);

/** Which couriers the fraud check can use (for the Fraud Check page) */
function connections() {
    return COURIERS.map((c) => ({ key: c.key, name: c.name, connected: courierConfig.isConfigured(c.key) }));
}

// ---------------------------------------------------------------- checking
async function askCouriers(phone) {
    return Promise.all(COURIERS.map(async (c) => {
        if (!courierConfig.isConfigured(c.key)) return { key: c.key, name: c.name, status: 'not_configured' };
        try {
            return { key: c.key, name: c.name, status: 'ok', ...(await c.check(phone)) };
        } catch (e) {
            console.error(`[fraud-check] ${c.name}:`, e.message);
            return { key: c.key, name: c.name, status: 'error', error: e.message };
        }
    }));
}

// ---- store's own data
const phoneVariants = (local) => [local, '88' + local, '+88' + local, local.slice(1)];

async function ownHistory(local) {
    const variants = phoneVariants(local);
    const orders = await prisma.onlineOrder.findMany({
        where: { OR: [{ customer: { phone: { in: variants } } }, { shippingAddress: { phoneNumber: { in: variants } } }] },
        select: { status: true },
    }).catch(() => []);
    const count = (...s) => orders.filter((o) => s.includes(o.status)).length;
    const delivered = count('Delivered');
    const returned = count('Returned');
    const cancelled = count('Cancelled');
    const fake = count('Fake');
    return { orders: orders.length, delivered, returned, cancelled, fake, ratio: ratioOf(delivered, delivered + returned) };
}

async function reportsFor(local) {
    return prisma.fraudReport.findMany({
        where: { phone: local },
        orderBy: { createdAt: 'desc' },
        select: { id: true, reason: true, orderId: true, reportedBy: true, createdAt: true },
    }).catch(() => []);
}

/**
 * risk: 'new' (no parcels anywhere), 'low', 'medium', 'high'
 * Courier data already contains this store's parcels, so the store's own orders are
 * only used when no courier has any record.
 */
function verdict(couriers, own, reportCount) {
    const ok = couriers.filter((c) => c.status === 'ok');
    const hasCounts = (c) => c.total !== null && c.total !== undefined;
    const counted = ok.filter(hasCounts);
    // Couriers that give only a percentage (Steadfast hides counts unless you book regularly)
    const ratioOnly = ok.filter((c) => !hasCounts(c) && c.ratio !== null && c.ratio !== undefined);
    const delivered = counted.reduce((s, c) => s + (Number(c.delivered) || 0), 0);
    const cancelled = counted.reduce((s, c) => s + (Number(c.cancelled) || 0), 0);
    let total = delivered + cancelled;
    let ratio = ratioOf(delivered, total);
    let source = 'couriers';
    const approx = ratioOnly.length > 0;
    if (approx) {
        // no counts to weight a percentage by: average it with the counted figure
        const parts = [...(total > 0 ? [ratio] : []), ...ratioOnly.map((c) => Number(c.ratio))];
        ratio = Math.round((parts.reduce((s, r) => s + r, 0) / parts.length) * 10) / 10;
    }
    const volume = ratioOnly.map((c) => c.volume).filter(Boolean).join(' + ') || null;
    if (!total && !approx && own.delivered + own.returned > 0) {
        total = own.delivered + own.returned;
        ratio = own.ratio;
        source = 'store';
    }
    const merchantReports = ok.reduce((s, c) => s + (Number(c.reports) || 0), 0);
    // Every set-up courier failed (inactive account, wrong keys, limit): we do NOT know,
    // which is not the same as "no history" for this number
    let risk = !ok.length && couriers.some((c) => c.status === 'error') ? 'unchecked' : 'new';
    if (ratio !== null && (total > 0 || approx)) risk = ratio >= 80 ? 'low' : ratio >= 50 ? 'medium' : 'high';
    // other merchants' reports (a signal, not a verdict): one report -> at least medium, two or more -> high
    if (merchantReports >= 2) risk = 'high';
    else if (merchantReports === 1 && risk !== 'high') risk = 'medium';
    if (reportCount || own.fake) risk = 'high';
    return {
        total, delivered: source === 'couriers' ? delivered : own.delivered, cancelled: source === 'couriers' ? cancelled : own.returned,
        ratio, risk, source, approx, volume, merchantReports,
    };
}

// Put the result on the number's open follow-up tasks (the "% Delivery" there)
async function applyToFollowUps(local, summary) {
    if (summary.ratio == null && summary.risk !== 'high') return;
    const data = {};
    if (summary.ratio != null) data.deliverySuccessRate = Math.round(summary.ratio);
    if (summary.risk === 'high') data.customerHistoryBadge = 'High Return Risk';
    await prisma.followUpTask.updateMany({
        where: { customerPhone: { in: phoneVariants(local) }, status: { notIn: ['Converted', 'Archived'] } },
        data,
    }).catch(() => {});
}

// Same phone asked twice at once (order list + drawer) -> one courier round trip
const inFlight = new Map();

/**
 * Full fraud check for one phone number.
 * @param {string} phone any Bangladeshi format
 * @param {{ refresh?: boolean }} opts refresh=true skips the cache
 */
async function checkPhone(phone, { refresh = false } = {}) {
    const local = normalizePhone(phone);
    if (!local) throw httpError('Invalid Bangladeshi mobile number');

    const configured = configuredKeys();
    let couriers, checkedAt, cached = false;

    const saved = await prisma.courierFraudCheck.findUnique({ where: { phone: local } }).catch(() => null);
    const fresh = saved && Date.now() - new Date(saved.checkedAt).getTime() < cacheHours() * 3600 * 1000;
    if (!refresh && fresh) {
        couriers = saved.result?.couriers || [];
        checkedAt = saved.checkedAt;
        cached = true;
    } else if (configured.length) {
        if (!inFlight.has(local)) {
            inFlight.set(local, askCouriers(local).finally(() => inFlight.delete(local)));
        }
        couriers = await inFlight.get(local);
        checkedAt = new Date();
        if (couriers.some((c) => c.status === 'ok')) {
            const data = { result: { couriers }, checkedAt };
            await prisma.courierFraudCheck.upsert({ where: { phone: local }, create: { phone: local, ...data }, update: data }).catch((e) => console.error('[fraud-check] cache save:', e.message));
        } else if (saved) {
            // every courier failed (rate limit, login): show the last good result instead
            couriers = saved.result?.couriers || [];
            checkedAt = saved.checkedAt;
            cached = true;
        }
    } else {
        couriers = COURIERS.map((c) => ({ key: c.key, name: c.name, status: 'not_configured' }));
        checkedAt = null;
    }

    const [own, reports] = await Promise.all([ownHistory(local), reportsFor(local)]);
    const summary = verdict(couriers, own, reports.length);
    if (!cached && configured.length) applyToFollowUps(local, summary);
    return { phone: local, configured: configured.length > 0, couriers, summary, own, reports, checkedAt, cached };
}

// ---- background queue: numbers nobody has checked yet, one at a time so couriers are not flooded
const queue = [];
const queued = new Set();
let running = false;
// Numbers whose last background check reached no courier: { error, at }. The list shows
// "Could not check" with the reason, and the number is not asked again for a while.
const failures = new Map();
const RETRY_FAILED_MS = 15 * 60 * 1000;
const failedRecently = (p) => {
    const f = failures.get(p);
    return Boolean(f) && Date.now() - f.at < RETRY_FAILED_MS;
};
async function runQueue() {
    running = true;
    while (queue.length) {
        const phone = queue.shift();
        try {
            const res = await checkPhone(phone);
            const reached = res.cached || res.couriers.some((c) => c.status === 'ok');
            if (reached) failures.delete(phone);
            else {
                const error = res.couriers.filter((c) => c.error).map((c) => `${c.name}: ${c.error}`).join(' · ') || 'No courier answered';
                failures.set(phone, { error, at: Date.now() });
            }
        } catch (e) {
            failures.set(phone, { error: e.message, at: Date.now() });
            console.error('[fraud-check] queue:', e.message);
        }
        queued.delete(phone);
        await sleep(1500);
    }
    running = false;
}
async function queueChecks(phones) {
    if (!configuredKeys().length) return 0;
    let added = 0;
    for (const p of phones) {
        const local = normalizePhone(p);
        if (!local || queued.has(local) || queue.length >= 100) continue;
        queued.add(local);
        queue.push(local);
        added++;
    }
    if (added && !running) runQueue();
    return added;
}

/**
 * Saved results only (no courier calls), for badges in the order and follow-up lists.
 * checkMissing=true queues a background check for numbers without a recent result.
 * Returns { summaries: { phone: summary }, pending: [phones being checked] }
 */
async function cachedSummaries(phones, { checkMissing = false } = {}) {
    const locals = [...new Set((phones || []).map(normalizePhone).filter(Boolean))].slice(0, 200);
    if (!locals.length) return { summaries: {}, pending: [] };
    const [rows, reports] = await Promise.all([
        prisma.courierFraudCheck.findMany({ where: { phone: { in: locals } } }).catch(() => []),
        prisma.fraudReport.groupBy({ by: ['phone'], where: { phone: { in: locals } }, _count: { _all: true } }).catch(() => []),
    ]);
    const reported = new Map(reports.map((r) => [r.phone, r._count._all]));
    const noOwn = { delivered: 0, returned: 0, fake: 0, ratio: null };
    const summaries = {};
    for (const r of rows) {
        const n = reported.get(r.phone) || 0;
        summaries[r.phone] = { ...verdict(r.result?.couriers || [], noOwn, n), checkedAt: r.checkedAt, reports: n };
    }
    for (const [phone, n] of reported) {
        if (!summaries[phone]) summaries[phone] = { total: 0, delivered: 0, cancelled: 0, ratio: null, risk: 'high', source: 'reports', checkedAt: null, reports: n };
    }
    const stale = new Set(rows.filter((r) => Date.now() - new Date(r.checkedAt).getTime() >= cacheHours() * 3600 * 1000).map((r) => r.phone));
    const missing = locals.filter((p) => !rows.some((r) => r.phone === p) || stale.has(p));
    for (const p of missing) {
        const f = failures.get(p);
        if (f && !summaries[p]) summaries[p] = { total: 0, delivered: 0, cancelled: 0, ratio: null, risk: 'unchecked', source: 'couriers', checkedAt: new Date(f.at), reports: 0, error: f.error };
    }
    if (checkMissing) await queueChecks(missing.filter((p) => !failedRecently(p)));
    // numbers still waiting in the background queue: the page polls until this is empty
    const pending = missing.filter((p) => queued.has(p));
    return { summaries, pending };
}

async function addReport({ phone, reason, orderId, reportedBy }) {
    const local = normalizePhone(phone);
    if (!local) throw httpError('Invalid Bangladeshi mobile number');
    if (!String(reason || '').trim()) throw httpError('Reason is required');
    const report = await prisma.fraudReport.create({
        data: { phone: local, reason: String(reason).trim().slice(0, 500), orderId: orderId ? Number(orderId) : null, reportedBy: reportedBy || null },
    });
    applyToFollowUps(local, { ratio: null, risk: 'high' });
    return report;
}

async function removeReport(id) {
    return prisma.fraudReport.delete({ where: { id: Number(id) } });
}

/**
 * After a new order: check the number in the background so the result is ready when
 * the team opens the order (and its follow-up task shows the courier-wide rate).
 */
function checkInBackground(phone) {
    if (!normalizePhone(phone)) return;
    queueChecks([phone]).catch((e) => console.error('[fraud-check] background:', e.message));
}

module.exports = {
    checkPhone, cachedSummaries, addReport, removeReport, checkInBackground, normalizePhone,
    connections, COURIERS,
};
