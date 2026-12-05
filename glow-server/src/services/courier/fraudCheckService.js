/**
 * Courier fraud check: a phone number's delivery history across Bangladeshi couriers.
 *
 * Each courier gives its merchants the delivered / cancelled count of any phone number
 * inside the merchant panel. We log in with the store's own merchant account (env),
 * ask every configured courier in parallel, cache the combined result in the database,
 * and add the store's own order history and its own fake reports on top.
 *
 * Env (a courier is skipped when its login is not set):
 *   STEADFAST_MERCHANT_EMAIL, STEADFAST_MERCHANT_PASSWORD   (steadfast.com.bd panel login)
 *   PATHAO_MERCHANT_USERNAME, PATHAO_MERCHANT_PASSWORD      (falls back to PATHAO_USERNAME / PATHAO_PASSWORD)
 *   REDX_PHONE, REDX_PASSWORD
 *   PAPERFLY_USERNAME, PAPERFLY_PASSWORD
 *   CARRYBEE_PHONE, CARRYBEE_PASSWORD
 *   FRAUD_CHECK_CACHE_HOURS   how long a result is reused (default 12)
 *   FRAUD_CHECK_MOCK_URL      testing only: send every courier call to this server instead
 */
const axios = require('axios');
const prisma = require('../../utils/db');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36';
const TIMEOUT = 15000;
const SESSION_MS = 50 * 60 * 1000;

const env = (...keys) => keys.map((k) => process.env[k]).find((v) => v && String(v).trim()) || '';
const cacheHours = () => Math.max(0, Number(process.env.FRAUD_CHECK_CACHE_HOURS ?? 12));

// Testing hook: https://steadfast.com.bd/login -> <mock>/steadfast/login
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

// ---- tiny cookie jar (Steadfast and Carrybee keep the login in cookies)
const mergeCookies = (jar, res) => {
    for (const c of res.headers['set-cookie'] || []) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
    }
    return jar;
};
const cookieHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');

const ratioOf = (delivered, total) => (total > 0 ? Math.round((delivered / total) * 1000) / 10 : null);
const row = (delivered, cancelled) => {
    delivered = Math.max(0, Number(delivered) || 0);
    cancelled = Math.max(0, Number(cancelled) || 0);
    const total = delivered + cancelled;
    return { total, delivered, cancelled, ratio: ratioOf(delivered, total) };
};

// Logged-in sessions per courier, shared by all checks; a login in progress is shared too
const sessions = {};
async function session(key, login, fresh = false) {
    const s = sessions[key];
    if (!fresh && s && s.expires > Date.now()) return s.value;
    if (!fresh && s?.pending) return s.pending;
    const pending = login()
        .then((value) => { sessions[key] = { value, expires: Date.now() + SESSION_MS }; return value; })
        .catch((e) => { delete sessions[key]; throw e; });
    sessions[key] = { pending };
    return pending;
}
// Run a lookup; when the session has expired on the courier side, log in once more and retry
async function withSession(key, login, lookup) {
    try {
        return await lookup(await session(key, login));
    } catch (e) {
        if (!e.relogin) throw e;
        return lookup(await session(key, login, true));
    }
}
const expired = (msg) => Object.assign(new Error(msg), { relogin: true });

// ---------------------------------------------------------------- couriers
const COURIERS = [
    {
        key: 'steadfast',
        name: 'Steadfast',
        configured: () => env('STEADFAST_MERCHANT_EMAIL') && env('STEADFAST_MERCHANT_PASSWORD'),
        async check(phone) {
            const login = async () => {
                const jar = {};
                const page = await axios.get(url('steadfast', 'https://steadfast.com.bd/login'), {
                    headers: { 'User-Agent': UA }, timeout: TIMEOUT,
                });
                mergeCookies(jar, page);
                const token = (String(page.data).match(/name="_token"\s+value="([^"]+)"/) || [])[1];
                if (!token) throw new Error('Login page did not load');
                const res = await axios.post(
                    url('steadfast', 'https://steadfast.com.bd/login'),
                    new URLSearchParams({ _token: token, email: env('STEADFAST_MERCHANT_EMAIL'), password: env('STEADFAST_MERCHANT_PASSWORD') }).toString(),
                    {
                        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookieHeader(jar), Referer: 'https://steadfast.com.bd/login' },
                        maxRedirects: 0, validateStatus: (s) => s < 400, timeout: TIMEOUT,
                    }
                );
                mergeCookies(jar, res);
                if (/\/login/.test(res.headers.location || '')) throw new Error('Wrong email or password');
                return jar;
            };
            return withSession('steadfast', login, async (jar) => {
                const res = await axios.get(url('steadfast', `https://steadfast.com.bd/user/frauds/check/${phone}`), {
                    headers: { 'User-Agent': UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Cookie: cookieHeader(jar), Referer: 'https://steadfast.com.bd/' },
                    maxRedirects: 0, validateStatus: (s) => s < 500, timeout: TIMEOUT,
                });
                const d = res.data;
                if (!d || typeof d !== 'object' || !('total_delivered' in d)) throw expired('Session expired');
                return row(d.total_delivered, d.total_cancelled);
            });
        },
    },
    {
        key: 'pathao',
        name: 'Pathao',
        configured: () => env('PATHAO_MERCHANT_USERNAME', 'PATHAO_USERNAME', 'PATHAO_CLIENT_EMAIL') && env('PATHAO_MERCHANT_PASSWORD', 'PATHAO_PASSWORD', 'PATHAO_CLIENT_PASSWORD'),
        async check(phone) {
            const login = async () => {
                const res = await axios.post(url('pathao', 'https://merchant.pathao.com/api/v1/login'), {
                    username: env('PATHAO_MERCHANT_USERNAME', 'PATHAO_USERNAME', 'PATHAO_CLIENT_EMAIL'),
                    password: env('PATHAO_MERCHANT_PASSWORD', 'PATHAO_PASSWORD', 'PATHAO_CLIENT_PASSWORD'),
                }, { headers: { 'User-Agent': UA }, timeout: TIMEOUT });
                const token = String(res.data?.access_token || '').trim();
                if (!token) throw new Error('Wrong username or password');
                return token;
            };
            return withSession('pathao', login, async (token) => {
                const res = await axios.post(url('pathao', 'https://merchant.pathao.com/api/v1/user/success'), { phone }, {
                    headers: { 'User-Agent': UA, Authorization: `Bearer ${token}` },
                    validateStatus: (s) => s < 500, timeout: TIMEOUT,
                });
                if (res.status === 401) throw expired('Session expired');
                const c = res.data?.data?.customer;
                if (!c) throw new Error(res.status === 429 ? 'Too many checks, try again in a minute' : 'Unexpected response');
                const total = Number(c.total_delivery) || 0;
                const delivered = Number(c.successful_delivery) || 0;
                return { ...row(delivered, total - delivered), rating: res.data?.data?.customer_rating || null };
            });
        },
    },
    {
        key: 'redx',
        name: 'RedX',
        configured: () => env('REDX_PHONE') && env('REDX_PASSWORD'),
        async check(phone) {
            const headers = { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' };
            const login = async () => {
                const res = await axios.post(url('redx', 'https://api.redx.com.bd/v4/auth/login'), {
                    phone: '88' + normalizePhone(env('REDX_PHONE')),
                    password: env('REDX_PASSWORD'),
                }, { headers, timeout: TIMEOUT });
                const token = res.data?.data?.accessToken;
                if (!token) throw new Error('Wrong phone or password');
                return token;
            };
            return withSession('redx', login, async (token) => {
                const res = await axios.get(url('redx', `https://redx.com.bd/api/redx_se/admin/parcel/customer-success-return-rate?phoneNumber=88${phone}`), {
                    headers: { ...headers, Authorization: `Bearer ${token}` },
                    validateStatus: (s) => s < 500, timeout: TIMEOUT,
                });
                if (res.status === 401) throw expired('Session expired');
                const d = res.data?.data;
                if (res.status >= 400 || !d) throw new Error('Too many checks, try again in a minute');
                const total = Number(d.totalParcels) || 0;
                const delivered = Number(d.deliveredParcels) || 0;
                return row(delivered, total - delivered);
            });
        },
    },
    {
        key: 'paperfly',
        name: 'Paperfly',
        configured: () => env('PAPERFLY_USERNAME') && env('PAPERFLY_PASSWORD'),
        async check(phone) {
            const base = 'https://go-app.paperfly.com.bd/merchant/api/react';
            const login = async () => {
                const res = await axios.post(url('paperfly', `${base}/authentication/login_using_password.php`), {
                    username: env('PAPERFLY_USERNAME'), password: env('PAPERFLY_PASSWORD'),
                }, { headers: { 'User-Agent': UA }, timeout: TIMEOUT });
                if (!res.data?.token) throw new Error('Wrong username or password');
                return res.data.token;
            };
            return withSession('paperfly', login, async (token) => {
                const res = await axios.post(url('paperfly', `${base}/smart-check/list.php`), { search_text: phone, limit: 50, page: 1 }, {
                    headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', Authorization: `Bearer ${token}` },
                    validateStatus: (s) => s < 500, timeout: TIMEOUT,
                });
                if (res.status === 401) throw expired('Session expired');
                if (!res.data || !('totalRecords' in res.data)) throw new Error('Unexpected response');
                let delivered = 0, cancelled = 0;
                for (const r of res.data.records || []) {
                    const s = String(r.status || '').toLowerCase();
                    if (/deliver|success/.test(s)) delivered++;
                    else if (/return|cancel|fail/.test(s)) cancelled++;
                }
                return row(delivered, cancelled);
            });
        },
    },
    {
        key: 'carrybee',
        name: 'Carrybee',
        configured: () => env('CARRYBEE_PHONE') && env('CARRYBEE_PASSWORD'),
        async check(phone) {
            const headers = { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://merchant.carrybee.com/login' };
            const login = async () => {
                const jar = {};
                const csrf = await axios.get(url('carrybee', 'https://merchant.carrybee.com/api/auth/csrf'), { headers, timeout: TIMEOUT });
                mergeCookies(jar, csrf);
                const res = await axios.post(
                    url('carrybee', 'https://merchant.carrybee.com/api/auth/callback/login'),
                    new URLSearchParams({
                        phone: '+88' + normalizePhone(env('CARRYBEE_PHONE')), password: env('CARRYBEE_PASSWORD'),
                        csrfToken: csrf.data?.csrfToken || '', callbackUrl: 'https://merchant.carrybee.com/login',
                    }).toString(),
                    { headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookieHeader(jar) }, maxRedirects: 0, validateStatus: (s) => s < 400, timeout: TIMEOUT }
                );
                mergeCookies(jar, res);
                const ses = await axios.get(url('carrybee', 'https://merchant.carrybee.com/api/auth/session'), { headers: { ...headers, Cookie: cookieHeader(jar) }, timeout: TIMEOUT });
                const token = ses.data?.accessToken;
                const business = ses.data?.user?.selectedBusinessId;
                if (!token || !business) throw new Error('Wrong phone or password');
                return { token, business };
            };
            return withSession('carrybee', login, async ({ token, business }) => {
                const res = await axios.get(url('carrybee', `https://api-merchant.carrybee.com/api/v2/businesses/${business}/customers/${encodeURIComponent('+88' + phone)}`), {
                    headers: { ...headers, Authorization: `Bearer ${token}` },
                    validateStatus: (s) => s < 500, timeout: TIMEOUT,
                });
                if (res.status === 401) throw expired('Session expired');
                const d = res.data?.data;
                if (!d || !('total_order' in d)) throw new Error('Unexpected response');
                const total = Number(d.total_order) || 0;
                const cancelled = Number(d.cancelled_order) || 0;
                return row(total - cancelled, cancelled);
            });
        },
    },
];

async function askCouriers(phone) {
    return Promise.all(COURIERS.map(async (c) => {
        if (!c.configured()) return { key: c.key, name: c.name, status: 'not_configured' };
        try {
            return { key: c.key, name: c.name, status: 'ok', ...(await c.check(phone)) };
        } catch (e) {
            const msg = e.response ? `${e.message}` : e.message;
            console.error(`[fraud-check] ${c.name}:`, msg);
            return { key: c.key, name: c.name, status: 'error', error: msg };
        }
    }));
}

// ---------------------------------------------------------------- store's own data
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
function verdict(couriers, own, reports) {
    const ok = couriers.filter((c) => c.status === 'ok');
    const delivered = ok.reduce((s, c) => s + c.delivered, 0);
    const cancelled = ok.reduce((s, c) => s + c.cancelled, 0);
    let total = delivered + cancelled;
    let ratio = ratioOf(delivered, total);
    let source = 'couriers';
    if (!total && own.delivered + own.returned > 0) {
        total = own.delivered + own.returned;
        ratio = own.ratio;
        source = 'store';
    }
    let risk = 'new';
    if (total > 0) risk = ratio >= 80 ? 'low' : ratio >= 50 ? 'medium' : 'high';
    if (reports.length || own.fake) risk = 'high';
    return { total, delivered: source === 'couriers' ? delivered : own.delivered, cancelled: source === 'couriers' ? cancelled : own.returned, ratio, risk, source };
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
    if (!local) throw Object.assign(new Error('Invalid Bangladeshi mobile number'), { status: 400 });

    const configured = COURIERS.filter((c) => c.configured()).map((c) => c.key);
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
    return {
        phone: local,
        configured: configured.length > 0,
        couriers,
        summary: verdict(couriers, own, reports),
        own,
        reports,
        checkedAt,
        cached,
    };
}

/** Cached results only (no courier calls), for showing badges in the order list */
async function cachedSummaries(phones) {
    const locals = [...new Set((phones || []).map(normalizePhone).filter(Boolean))].slice(0, 200);
    if (!locals.length) return {};
    const [rows, reports] = await Promise.all([
        prisma.courierFraudCheck.findMany({ where: { phone: { in: locals } } }).catch(() => []),
        prisma.fraudReport.groupBy({ by: ['phone'], where: { phone: { in: locals } }, _count: { _all: true } }).catch(() => []),
    ]);
    const reported = new Map(reports.map((r) => [r.phone, r._count._all]));
    const out = {};
    for (const r of rows) {
        const reps = Array(reported.get(r.phone) || 0).fill({});
        out[r.phone] = { ...verdict(r.result?.couriers || [], { delivered: 0, returned: 0, fake: 0, ratio: null }, reps), checkedAt: r.checkedAt, reports: reps.length };
    }
    for (const [phone, n] of reported) {
        if (!out[phone]) out[phone] = { total: 0, delivered: 0, cancelled: 0, ratio: null, risk: 'high', source: 'reports', checkedAt: null, reports: n };
    }
    return out;
}

async function addReport({ phone, reason, orderId, reportedBy }) {
    const local = normalizePhone(phone);
    if (!local) throw Object.assign(new Error('Invalid Bangladeshi mobile number'), { status: 400 });
    if (!String(reason || '').trim()) throw Object.assign(new Error('Reason is required'), { status: 400 });
    return prisma.fraudReport.create({
        data: { phone: local, reason: String(reason).trim().slice(0, 500), orderId: orderId ? Number(orderId) : null, reportedBy: reportedBy || null },
    });
}

async function removeReport(id) {
    return prisma.fraudReport.delete({ where: { id: Number(id) } });
}

/**
 * After a new order: check the number in the background so the result is ready
 * when the team opens the order, and put the courier-wide delivery rate on the
 * confirmation follow-up task. Never throws.
 */
function checkInBackground(phone, orderId) {
    if (!normalizePhone(phone) || !COURIERS.some((c) => c.configured())) return;
    checkPhone(phone)
        .then(async ({ summary }) => {
            if (!orderId || summary.ratio == null) return;
            const data = { deliverySuccessRate: Math.round(summary.ratio) };
            if (summary.risk === 'high') data.customerHistoryBadge = 'High Return Risk';
            await prisma.followUpTask.updateMany({ where: { orderId: Number(orderId) }, data });
        })
        .catch((e) => console.error('[fraud-check] background:', e.message));
}

module.exports = { checkPhone, cachedSummaries, addReport, removeReport, checkInBackground, normalizePhone, COURIERS };
