/**
 * Courier fraud check: a phone number's delivery history across Bangladeshi couriers.
 *
 * Each courier gives its merchants the delivered / cancelled count of any phone number
 * inside the merchant panel. We log in with the store's own merchant account, ask every
 * connected courier in parallel, cache the combined result in the database, and add the
 * store's own order history and its own fake reports on top.
 *
 * Merchant logins are saved from the admin panel (Courier -> Fraud Check), encrypted in
 * the CourierLogins table. A courier with no saved login falls back to these env vars:
 *   STEADFAST_MERCHANT_EMAIL, STEADFAST_MERCHANT_PASSWORD   (steadfast.com.bd panel login)
 *   PATHAO_MERCHANT_USERNAME, PATHAO_MERCHANT_PASSWORD      (falls back to PATHAO_USERNAME / PATHAO_PASSWORD)
 *   REDX_PHONE, REDX_PASSWORD
 *   PAPERFLY_USERNAME, PAPERFLY_PASSWORD
 *   CARRYBEE_PHONE, CARRYBEE_PASSWORD
 * Other env:
 *   FRAUD_CHECK_SECRET        key for encrypting saved logins (falls back to JWT_SECRET / BETTER_AUTH_SECRET)
 *   FRAUD_CHECK_CACHE_HOURS   how long a result is reused (default 12)
 *   FRAUD_CHECK_MOCK_URL      testing only: send every courier call to this server instead
 */
const crypto = require('crypto');
const axios = require('axios');
const prisma = require('../../utils/db');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36';
const TIMEOUT = 15000;
const SESSION_MS = 50 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = (...keys) => keys.map((k) => process.env[k]).find((v) => v && String(v).trim()) || '';
const cacheHours = () => Math.max(0, Number(process.env.FRAUD_CHECK_CACHE_HOURS ?? 12));
const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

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

// ---- saved logins are encrypted with AES-256-GCM
function secretKey() {
    const secret = env('FRAUD_CHECK_SECRET', 'JWT_SECRET', 'BETTER_AUTH_SECRET');
    if (!secret) throw httpError('Server secret is missing (set FRAUD_CHECK_SECRET)', 500);
    return crypto.createHash('sha256').update(`courier-login:${secret}`).digest();
}
function encrypt(text) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
    const data = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}
function decrypt(value) {
    const [v, iv, tag, data] = String(value || '').split(':');
    if (v !== 'v1') throw new Error('Unknown format');
    const d = crypto.createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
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

// Logged-in sessions per courier account, shared by all checks; a login in progress is shared too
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
async function withSession(key, login, lookup, fresh = false) {
    try {
        return await lookup(await session(key, login, fresh));
    } catch (e) {
        if (!e.relogin || fresh) throw e;
        return lookup(await session(key, login, true));
    }
}
const expired = (msg) => Object.assign(new Error(msg), { relogin: true });
const sessionKey = (courier, cred) => `${courier}:${cred.username}`;

// ---------------------------------------------------------------- couriers
// check(phone, cred, fresh) -> { total, delivered, cancelled, ratio }
const COURIERS = [
    {
        key: 'steadfast',
        name: 'Steadfast',
        userLabel: 'Email',
        envUser: ['STEADFAST_MERCHANT_EMAIL'],
        envPass: ['STEADFAST_MERCHANT_PASSWORD'],
        async check(phone, cred, fresh) {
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
                    new URLSearchParams({ _token: token, email: cred.username, password: cred.password }).toString(),
                    {
                        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookieHeader(jar), Referer: 'https://steadfast.com.bd/login' },
                        maxRedirects: 0, validateStatus: (s) => s < 400, timeout: TIMEOUT,
                    }
                );
                mergeCookies(jar, res);
                if (/\/login/.test(res.headers.location || '')) throw new Error('Wrong email or password');
                return jar;
            };
            return withSession(sessionKey('steadfast', cred), login, async (jar) => {
                const res = await axios.get(url('steadfast', `https://steadfast.com.bd/user/frauds/check/${phone}`), {
                    headers: { 'User-Agent': UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Cookie: cookieHeader(jar), Referer: 'https://steadfast.com.bd/' },
                    maxRedirects: 0, validateStatus: (s) => s < 500, timeout: TIMEOUT,
                });
                const d = res.data;
                if (!d || typeof d !== 'object' || !('total_delivered' in d)) throw expired('Session expired');
                return row(d.total_delivered, d.total_cancelled);
            }, fresh);
        },
    },
    {
        key: 'pathao',
        name: 'Pathao',
        userLabel: 'Email or phone',
        envUser: ['PATHAO_MERCHANT_USERNAME', 'PATHAO_USERNAME', 'PATHAO_CLIENT_EMAIL'],
        envPass: ['PATHAO_MERCHANT_PASSWORD', 'PATHAO_PASSWORD', 'PATHAO_CLIENT_PASSWORD'],
        async check(phone, cred, fresh) {
            const login = async () => {
                const res = await axios.post(url('pathao', 'https://merchant.pathao.com/api/v1/login'), {
                    username: cred.username, password: cred.password,
                }, { headers: { 'User-Agent': UA }, validateStatus: (s) => s < 500, timeout: TIMEOUT });
                const token = String(res.data?.access_token || '').trim();
                if (!token) throw new Error('Wrong username or password');
                return token;
            };
            return withSession(sessionKey('pathao', cred), login, async (token) => {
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
            }, fresh);
        },
    },
    {
        key: 'redx',
        name: 'RedX',
        userLabel: 'Phone',
        envUser: ['REDX_PHONE'],
        envPass: ['REDX_PASSWORD'],
        async check(phone, cred, fresh) {
            const headers = { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' };
            const login = async () => {
                const res = await axios.post(url('redx', 'https://api.redx.com.bd/v4/auth/login'), {
                    phone: '88' + normalizePhone(cred.username),
                    password: cred.password,
                }, { headers, validateStatus: (s) => s < 500, timeout: TIMEOUT });
                const token = res.data?.data?.accessToken;
                if (!token) throw new Error('Wrong phone or password');
                return token;
            };
            return withSession(sessionKey('redx', cred), login, async (token) => {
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
            }, fresh);
        },
    },
    {
        key: 'paperfly',
        name: 'Paperfly',
        userLabel: 'Username',
        envUser: ['PAPERFLY_USERNAME'],
        envPass: ['PAPERFLY_PASSWORD'],
        async check(phone, cred, fresh) {
            const base = 'https://go-app.paperfly.com.bd/merchant/api/react';
            const login = async () => {
                const res = await axios.post(url('paperfly', `${base}/authentication/login_using_password.php`), {
                    username: cred.username, password: cred.password,
                }, { headers: { 'User-Agent': UA }, validateStatus: (s) => s < 500, timeout: TIMEOUT });
                if (!res.data?.token) throw new Error('Wrong username or password');
                return res.data.token;
            };
            return withSession(sessionKey('paperfly', cred), login, async (token) => {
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
            }, fresh);
        },
    },
    {
        key: 'carrybee',
        name: 'Carrybee',
        userLabel: 'Phone',
        envUser: ['CARRYBEE_PHONE'],
        envPass: ['CARRYBEE_PASSWORD'],
        async check(phone, cred, fresh) {
            const headers = { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://merchant.carrybee.com/login' };
            const login = async () => {
                const jar = {};
                const csrf = await axios.get(url('carrybee', 'https://merchant.carrybee.com/api/auth/csrf'), { headers, timeout: TIMEOUT });
                mergeCookies(jar, csrf);
                const res = await axios.post(
                    url('carrybee', 'https://merchant.carrybee.com/api/auth/callback/login'),
                    new URLSearchParams({
                        phone: '+88' + normalizePhone(cred.username), password: cred.password,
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
            return withSession(sessionKey('carrybee', cred), login, async ({ token, business }) => {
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
            }, fresh);
        },
    },
];
const courierByKey = (key) => COURIERS.find((c) => c.key === key);

// ---------------------------------------------------------------- merchant logins
// Saved logins (admin panel) win over env; read from the database at most once a minute
let credCache = { at: 0, map: null };
async function loadCredentials(force = false) {
    if (!force && credCache.map && Date.now() - credCache.at < 60000) return credCache.map;
    const rows = await prisma.courierLogin.findMany().catch(() => []);
    const map = {};
    for (const c of COURIERS) {
        const saved = rows.find((r) => r.courier === c.key);
        if (saved) {
            if (!saved.enabled) { map[c.key] = null; continue; }
            try {
                map[c.key] = { username: saved.username, password: decrypt(saved.password), source: 'admin' };
            } catch (e) {
                console.error(`[fraud-check] ${c.name}: saved login cannot be read (${e.message})`);
                map[c.key] = null;
            }
        } else {
            const username = env(...c.envUser), password = env(...c.envPass);
            map[c.key] = username && password ? { username, password, source: 'env' } : null;
        }
    }
    credCache = { at: Date.now(), map };
    return map;
}
const forgetCourier = (key) => {
    credCache = { at: 0, map: null };
    for (const k of Object.keys(sessions)) if (k.startsWith(`${key}:`)) delete sessions[k];
};

/** Courier list for the settings page; passwords never leave the server */
async function listConnections() {
    const [rows, creds] = await Promise.all([prisma.courierLogin.findMany().catch(() => []), loadCredentials(true)]);
    return COURIERS.map((c) => {
        const saved = rows.find((r) => r.courier === c.key);
        const cred = creds[c.key];
        return {
            key: c.key,
            name: c.name,
            userLabel: c.userLabel,
            username: saved?.username || (cred?.source === 'env' ? cred.username : ''),
            hasPassword: Boolean(saved?.password || cred?.source === 'env'),
            enabled: saved ? saved.enabled : Boolean(cred),
            source: saved ? 'admin' : cred?.source || null,
            connected: Boolean(cred),
            lastStatus: saved?.lastStatus || null,
            lastError: saved?.lastError || null,
            lastTestedAt: saved?.lastTestedAt || null,
        };
    });
}

/** Log in and look up a sample number: proves the login works */
async function testCredential(c, cred) {
    try {
        await c.check('01700000000', cred, true);
        return { ok: true, message: 'Connected' };
    } catch (e) {
        return { ok: false, message: e.message || 'Could not connect' };
    }
}

/**
 * Save a courier's merchant login from the admin panel, then test it.
 * An empty password keeps the saved one.
 */
async function saveConnection(key, { username, password, enabled = true } = {}) {
    const c = courierByKey(key);
    if (!c) throw httpError('Unknown courier', 404);
    username = String(username || '').trim();
    if (!username) throw httpError(`${c.userLabel} is required`);
    const existing = await prisma.courierLogin.findUnique({ where: { courier: key } });
    let plain = String(password || '');
    if (!plain) {
        if (!existing) throw httpError('Password is required');
        plain = decrypt(existing.password);
    }
    const data = { username: username.slice(0, 200), password: encrypt(plain), enabled: Boolean(enabled) };
    let result = { ok: null, message: 'Disabled' };
    if (data.enabled) result = await testCredential(c, { username: data.username, password: plain });
    const status = { lastStatus: result.ok === null ? null : result.ok ? 'ok' : 'error', lastError: result.ok === false ? result.message : null, lastTestedAt: new Date() };
    await prisma.courierLogin.upsert({ where: { courier: key }, create: { courier: key, ...data, ...status }, update: { ...data, ...status } });
    forgetCourier(key);
    return result;
}

/** Test the current login of a courier (saved or env) */
async function testConnection(key) {
    const c = courierByKey(key);
    if (!c) throw httpError('Unknown courier', 404);
    const cred = (await loadCredentials(true))[key];
    if (!cred) throw httpError(`${c.name} is not connected`);
    forgetCourier(key);
    const result = await testCredential(c, cred);
    if (cred.source === 'admin') {
        await prisma.courierLogin.update({
            where: { courier: key },
            data: { lastStatus: result.ok ? 'ok' : 'error', lastError: result.ok ? null : result.message, lastTestedAt: new Date() },
        }).catch(() => {});
    }
    return result;
}

/** Remove the saved login (env login, if any, is used again) */
async function removeConnection(key) {
    if (!courierByKey(key)) throw httpError('Unknown courier', 404);
    await prisma.courierLogin.deleteMany({ where: { courier: key } });
    forgetCourier(key);
}

// ---------------------------------------------------------------- checking
async function askCouriers(phone, creds) {
    return Promise.all(COURIERS.map(async (c) => {
        const cred = creds[c.key];
        if (!cred) return { key: c.key, name: c.name, status: 'not_configured' };
        try {
            return { key: c.key, name: c.name, status: 'ok', ...(await c.check(phone, cred)) };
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
    if (reportCount || own.fake) risk = 'high';
    return { total, delivered: source === 'couriers' ? delivered : own.delivered, cancelled: source === 'couriers' ? cancelled : own.returned, ratio, risk, source };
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

    const creds = await loadCredentials();
    const configured = COURIERS.filter((c) => creds[c.key]).map((c) => c.key);
    let couriers, checkedAt, cached = false;

    const saved = await prisma.courierFraudCheck.findUnique({ where: { phone: local } }).catch(() => null);
    const fresh = saved && Date.now() - new Date(saved.checkedAt).getTime() < cacheHours() * 3600 * 1000;
    if (!refresh && fresh) {
        couriers = saved.result?.couriers || [];
        checkedAt = saved.checkedAt;
        cached = true;
    } else if (configured.length) {
        if (!inFlight.has(local)) {
            inFlight.set(local, askCouriers(local, creds).finally(() => inFlight.delete(local)));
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
async function runQueue() {
    running = true;
    while (queue.length) {
        const phone = queue.shift();
        try {
            await checkPhone(phone);
        } catch (e) {
            console.error('[fraud-check] queue:', e.message);
        }
        queued.delete(phone);
        await sleep(1500);
    }
    running = false;
}
async function queueChecks(phones) {
    const creds = await loadCredentials();
    if (!COURIERS.some((c) => creds[c.key])) return 0;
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
    if (checkMissing) await queueChecks(missing);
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
    listConnections, saveConnection, testConnection, removeConnection, COURIERS,
};
