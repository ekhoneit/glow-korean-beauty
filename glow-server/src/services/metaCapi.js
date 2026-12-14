/**
 * Meta Conversions API (CAPI): the same events as the browser Pixel, sent from the server,
 * so ad blockers and iOS do not lose them.
 *
 * - Settings come from the admin panel (Analytics -> Pixel, GTM & GA -> Meta Conversions API).
 *   The Pixel ID is the one saved for the Pixel; the access token is stored encrypted in the
 *   CourierSettings table under the row "meta_capi" (the table that keeps integration secrets).
 * - Purchase is sent here when a storefront order is created. The browser Pixel sends its own
 *   Purchase with the same event_id ("purchase_<orderNumber>"), so Meta counts it once.
 * - PageView / ViewContent / AddToCart / InitiateCheckout reach us from the storefront
 *   (POST /api/capi/event) with the event_id the Pixel used, for the same deduplication.
 *
 * Nothing here ever throws into the caller: a Meta outage must never break an order.
 */
const crypto = require('crypto');
const axios = require('axios');
const prisma = require('../utils/db');

const ROW = 'meta_capi';
const DEFAULT_API_VERSION = 'v24.0';
const CACHE_MS = 60 * 1000;
const RELAY_EVENTS = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Search'];

const httpError = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());

// ---------------------------------------------------------------- encryption
function key() {
    const secret = ['FRAUD_CHECK_SECRET', 'JWT_SECRET', 'BETTER_AUTH_SECRET'].map((k) => clean(process.env[k])).find(Boolean);
    if (!secret) throw httpError('Server secret is missing (JWT_SECRET)', 500);
    return crypto.createHash('sha256').update(`meta-capi:${secret}`).digest();
}
function encrypt(obj) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}
function decrypt(value) {
    if (!value) return {};
    const [v, iv, tag, data] = String(value).split(':');
    if (v !== 'v1') throw new Error('Unknown format');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8'));
}

// ---------------------------------------------------------------- settings
let cache = null; // { at, row, values }

async function read(force = false) {
    if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache;
    const [row, store] = await Promise.all([
        prisma.courierSetting.findUnique({ where: { courier: ROW } }).catch(() => null),
        prisma.storeSetting.findUnique({ where: { id: 1 }, select: { pixelId: true } }).catch(() => null),
    ]);
    let secrets = {};
    if (row?.secrets) {
        try { secrets = decrypt(row.secrets); } catch (e) { console.error('[meta-capi] saved token cannot be read:', e.message); }
    }
    const values = {
        pixelId: clean(store?.pixelId),
        accessToken: clean(secrets.accessToken),
        testEventCode: clean(row?.config?.testEventCode),
        apiVersion: /^v\d+\.\d+$/.test(clean(row?.config?.apiVersion)) ? clean(row.config.apiVersion) : DEFAULT_API_VERSION,
    };
    cache = { at: Date.now(), row, values, enabled: Boolean(row?.enabled) };
    return cache;
}

/** Ready to send: switched on, token saved, Pixel ID set */
async function active() {
    const c = await read();
    return c.enabled && c.values.accessToken && /^\d{6,20}$/.test(c.values.pixelId) ? c.values : null;
}
const isEnabled = async () => Boolean(await active().catch(() => null));

const mask = (v) => (v ? `••••${v.slice(-6)}` : '');

// counters since the server started (shown on the settings card)
const stats = { sent: 0, failed: 0, lastSuccessAt: null, lastErrorAt: null, lastError: null };

async function view() {
    const c = await read(true);
    return {
        enabled: c.enabled,
        active: c.enabled && Boolean(c.values.accessToken) && /^\d{6,20}$/.test(c.values.pixelId),
        pixelId: c.values.pixelId,
        tokenSet: Boolean(c.values.accessToken),
        tokenMasked: mask(c.values.accessToken),
        testEventCode: c.values.testEventCode,
        apiVersion: c.values.apiVersion,
        lastStatus: c.row?.lastStatus || null,
        lastError: c.row?.lastError || null,
        lastTestedAt: c.row?.lastTestedAt || null,
        stats: { ...stats },
    };
}

/** Save from the admin screen. An empty token keeps the saved one. */
async function save(body = {}) {
    const current = await read(true);
    const accessToken = clean(body.accessToken).replace(/\s+/g, '') || current.values.accessToken;
    const testEventCode = clean(body.testEventCode);
    const apiVersion = clean(body.apiVersion) || current.values.apiVersion || DEFAULT_API_VERSION;
    const enabled = body.enabled === undefined ? true : Boolean(body.enabled);

    if (!accessToken) throw httpError('Paste the Conversions API access token');
    if (!/^[A-Za-z0-9_\-|]{30,}$/.test(accessToken)) throw httpError('This does not look like an access token. Copy it again from Events Manager → Settings → Conversions API → Generate access token.');
    if (testEventCode && !/^[A-Za-z0-9]{3,30}$/.test(testEventCode)) throw httpError('Test event code looks like TEST12345 (letters and digits only)');
    if (!/^v\d+\.\d+$/.test(apiVersion)) throw httpError('Graph API version looks like v24.0');

    const data = {
        enabled,
        config: { testEventCode, apiVersion },
        secrets: encrypt({ accessToken }),
        lastStatus: null,
        lastError: null,
    };
    await prisma.courierSetting.upsert({ where: { courier: ROW }, update: data, create: { courier: ROW, ...data } });
    cache = null;
    return view();
}

async function remove() {
    await prisma.courierSetting.deleteMany({ where: { courier: ROW } });
    cache = null;
}

async function revealToken() {
    return (await read(true)).values.accessToken;
}

async function recordStatus(ok, error, tested = false) {
    await prisma.courierSetting.update({
        where: { courier: ROW },
        data: {
            lastStatus: ok ? 'ok' : 'error',
            lastError: ok ? null : String(error || '').slice(0, 500),
            ...(tested ? { lastTestedAt: new Date() } : {}),
        },
    }).catch(() => {});
}

// ---------------------------------------------------------------- customer data (hashed as Meta asks)
const sha = (v) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');
const hashed = (v) => (v ? sha(v) : undefined);

// Bangladesh numbers to 8801XXXXXXXXX (country code, digits only)
function normPhone(raw) {
    let d = clean(raw).replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('01')) d = `88${d}`;
    else if (d.length === 10 && d.startsWith('1')) d = `880${d}`;
    return d.length >= 8 && d.length <= 15 ? d : '';
}
function normEmail(raw) {
    const e = clean(raw).toLowerCase();
    // checkout placeholders such as guest_xxx@... are not the customer's address
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.startsWith('guest_') || e.includes('@guest.') || e.endsWith('.local')) return '';
    return e;
}
const normName = (raw) => clean(raw).toLowerCase().replace(/[.,'"`~!@#$%^&*()_+=[\]{};:<>?/\\|-]/g, '').replace(/\s+/g, ' ').trim();
const normCity = (raw) => clean(raw).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const normZip = (raw) => clean(raw).toLowerCase().replace(/\s+/g, '');

const validFbp = (v) => /^fb\.\d\.\d{10,16}\.[\w-]{3,}$/.test(clean(v)) ? clean(v) : '';
const validFbc = (v) => /^fb\.\d\.\d{10,16}\.[\w-]{3,}$/.test(clean(v)) ? clean(v) : '';
const validUrl = (v) => {
    const u = clean(v);
    return /^https?:\/\/[^\s]{3,1000}$/i.test(u) ? u.slice(0, 1000) : '';
};

/** The visitor's IP, the same way the order note records it (Cloudflare first) */
function clientIp(req) {
    const h = req?.headers || {};
    const ip = clean(
        h['cf-connecting-ip'] || h['true-client-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || h['x-real-ip'] ||
        req?.socket?.remoteAddress || req?.ip || ''
    ).replace(/^::ffff:/, '');
    return ip && ip !== '::1' && ip !== '127.0.0.1' ? ip : '';
}

/** user_data block. Only fields that exist are sent. */
function userData({ req, tracking = {}, email, phone, fullName, city, zip, externalIds = [] }) {
    const ud = {};
    const em = normEmail(email);
    const ph = normPhone(phone);
    if (em) ud.em = [sha(em)];
    if (ph) ud.ph = [sha(ph)];
    const parts = normName(fullName).split(' ').filter(Boolean);
    if (parts.length) {
        ud.fn = hashed(parts[0]);
        if (parts.length > 1) ud.ln = hashed(parts[parts.length - 1]);
    }
    const ct = normCity(city);
    if (ct && !/outside|dhakaoutside/.test(ct)) ud.ct = hashed(ct);
    const zp = normZip(zip);
    if (zp) ud.zp = hashed(zp);
    ud.country = [sha('bd')];
    const ext = externalIds.map(clean).filter(Boolean);
    if (ext.length) ud.external_id = [...new Set(ext)].slice(0, 3).map(sha);

    const ip = clientIp(req);
    if (ip) ud.client_ip_address = ip;
    const ua = clean(tracking.userAgent || req?.headers?.['user-agent']).slice(0, 500);
    if (ua) ud.client_user_agent = ua;
    const fbp = validFbp(tracking.fbp);
    if (fbp) ud.fbp = fbp;
    const fbc = validFbc(tracking.fbc);
    if (fbc) ud.fbc = fbc;
    return ud;
}

// ---------------------------------------------------------------- sending
async function post(cfg, events, testEventCode) {
    const url = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.pixelId}/events`;
    const body = { data: events, access_token: cfg.accessToken };
    const code = testEventCode === undefined ? cfg.testEventCode : testEventCode;
    if (code) body.test_event_code = code;
    const res = await axios.post(url, body, { timeout: 10000, validateStatus: () => true });
    if (res.status >= 200 && res.status < 300) return res.data || {};
    const err = res.data?.error;
    const message = err ? `${err.message}${err.error_user_msg ? ` — ${err.error_user_msg}` : ''} (code ${err.code}${err.error_subcode ? `/${err.error_subcode}` : ''})` : `HTTP ${res.status}`;
    throw Object.assign(new Error(message), { status: res.status, retry: res.status >= 500 || res.status === 429 });
}

let lastPersisted = null; // 'ok' | 'error': the saved status is written only when it changes
async function send(events) {
    try {
        const cfg = await active();
        if (!cfg || !events.length) return null;
        let result;
        try {
            result = await post(cfg, events);
        } catch (e) {
            // one retry for Meta outages / network errors, never for a bad request
            if (e.retry === false) throw e;
            await new Promise((r) => setTimeout(r, 2000));
            result = await post(cfg, events);
        }
        stats.sent += events.length;
        stats.lastSuccessAt = new Date().toISOString();
        if (lastPersisted !== 'ok') { lastPersisted = 'ok'; recordStatus(true); }
        return result;
    } catch (e) {
        stats.failed += events.length;
        stats.lastErrorAt = new Date().toISOString();
        stats.lastError = e.message;
        console.error(`[meta-capi] ${events.map((x) => x.event_name).join(',')} not sent: ${e.message}`);
        if (lastPersisted !== 'error') { lastPersisted = 'error'; recordStatus(false, e.message); }
        return null;
    }
}
const sendInBackground = (events) => { setImmediate(() => { send(events).catch(() => {}); }); };

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

// ---------------------------------------------------------------- Purchase (storefront order)
/**
 * Called after a storefront order is created. `tracking` is what the storefront sent with the
 * order (fbp, fbc, page URL, browser id); without it (an order typed in the admin panel) nothing is sent.
 */
function trackPurchase(order, req, tracking) {
    if (!order || !tracking || typeof tracking !== 'object') return;
    setImmediate(async () => {
        try {
            if (!(await active())) return;
            const addr = order.shippingAddress || {};
            const items = (order.orderItems || []).map((it) => ({
                id: String(it.productId ?? it.product?.id ?? ''),
                quantity: Number(it.quantity) || 1,
                item_price: num(it.unitPrice ?? it.product?.price),
            })).filter((c) => c.id);
            for (const b of order.bundleOrderItems || []) {
                items.push({ id: String(b.bundleId), quantity: Number(b.quantity) || 1, item_price: num(b.unitPrice) });
            }
            const event = {
                event_name: 'Purchase',
                event_time: Math.floor(Date.now() / 1000),
                event_id: `purchase_${order.orderNumber || order.id}`,
                action_source: 'website',
                user_data: userData({
                    req,
                    tracking,
                    email: order.customer?.email || req?.body?.customerEmail,
                    phone: addr.phoneNumber || order.customer?.phone,
                    fullName: addr.recipientName || order.customer?.fullName,
                    city: addr.city || addr.district,
                    zip: addr.postalCode,
                    externalIds: [order.customerId ? `cust_${order.customerId}` : '', tracking.browserId],
                }),
                custom_data: {
                    currency: 'BDT',
                    value: num(order.grandTotal),
                    order_id: String(order.orderNumber || order.id),
                    content_type: 'product',
                    content_ids: items.map((c) => c.id),
                    contents: items,
                    num_items: items.reduce((s, c) => s + c.quantity, 0),
                },
            };
            const url = validUrl(tracking.eventSourceUrl);
            if (url) event.event_source_url = url;
            await send([event]);
        } catch (e) {
            console.error('[meta-capi] Purchase build failed:', e.message);
        }
    });
}

// ---------------------------------------------------------------- browser events relayed by the storefront
const relayHits = new Map(); // ip -> { n, reset }
function relayAllowed(ip) {
    const now = Date.now();
    const hit = relayHits.get(ip);
    if (!hit || hit.reset < now) {
        relayHits.set(ip, { n: 1, reset: now + 60 * 1000 });
        if (relayHits.size > 5000) for (const [k, v] of relayHits) if (v.reset < now) relayHits.delete(k);
        return true;
    }
    hit.n += 1;
    return hit.n <= 120;
}

/** Validate a relayed event; returns the CAPI event or null */
function relayEvent(body, req) {
    const b = body && typeof body === 'object' ? body : {};
    const name = clean(b.eventName);
    if (!RELAY_EVENTS.includes(name)) return null;
    const eventId = clean(b.eventId);
    if (!/^[\w.:-]{6,100}$/.test(eventId)) return null;
    const url = validUrl(b.eventSourceUrl);
    if (!url) return null;
    const tracking = b.tracking && typeof b.tracking === 'object' ? b.tracking : {};
    const ua = clean(tracking.userAgent || req.headers['user-agent']);
    if (!ua) return null; // Meta requires the browser for website events

    const cd = b.customData && typeof b.customData === 'object' ? b.customData : {};
    const custom = {};
    if (cd.value !== undefined) {
        const v = num(cd.value);
        if (v >= 0 && v < 1e8) custom.value = v;
    }
    if (custom.value !== undefined) custom.currency = /^[A-Z]{3}$/.test(clean(cd.currency)) ? clean(cd.currency) : 'BDT';
    if (Array.isArray(cd.content_ids)) {
        const ids = cd.content_ids.map(clean).filter((x) => x && x.length <= 64).slice(0, 50);
        if (ids.length) { custom.content_ids = ids; custom.content_type = 'product'; }
    }
    if (cd.content_name) custom.content_name = clean(cd.content_name).slice(0, 200);
    if (cd.content_category) custom.content_category = clean(cd.content_category).slice(0, 200);
    if (Number.isInteger(cd.num_items) && cd.num_items > 0 && cd.num_items < 1000) custom.num_items = cd.num_items;
    if (name === 'Search' && cd.search_string) custom.search_string = clean(cd.search_string).slice(0, 200);

    // the browser's own clock may be off: never in the future, never older than an hour
    let time = Math.floor(Number(b.eventTime) || Date.now() / 1000);
    const now = Math.floor(Date.now() / 1000);
    if (time > now || time < now - 3600) time = now;

    const event = {
        event_name: name,
        event_time: time,
        event_id: eventId,
        action_source: 'website',
        event_source_url: url,
        user_data: userData({ req, tracking: { ...tracking, userAgent: ua }, externalIds: [tracking.browserId] }),
    };
    if (Object.keys(custom).length) event.custom_data = custom;
    return event;
}

/** POST /api/capi/event handler body: always answers fast, sends in the background */
async function relay(body, req) {
    if (!(await isEnabled())) return { accepted: false, reason: 'off' };
    if (!relayAllowed(clientIp(req) || 'unknown')) return { accepted: false, reason: 'rate' };
    const event = relayEvent(body, req);
    if (!event) return { accepted: false, reason: 'invalid' };
    sendInBackground([event]);
    return { accepted: true };
}

// ---------------------------------------------------------------- admin test
/** Sends one PageView (to Test Events when a test code is saved) and returns Meta's answer */
async function sendTest(req) {
    const c = await read(true);
    if (!c.values.accessToken) throw httpError('Save the access token first');
    if (!/^\d{6,20}$/.test(c.values.pixelId)) throw httpError('Set the Meta Pixel ID above first (Conversions API sends to that Pixel)');
    const cfg = c.values;
    const event = {
        event_name: 'PageView',
        event_time: Math.floor(Date.now() / 1000),
        event_id: `test_${crypto.randomUUID()}`,
        action_source: 'website',
        event_source_url: validUrl(req.headers?.origin ? `${req.headers.origin}/` : '') || 'https://example.com/',
        user_data: userData({ req }),
    };
    try {
        const result = await post(cfg, [event]);
        await recordStatus(true, null, true);
        lastPersisted = 'ok';
        return { eventsReceived: result.events_received ?? 0, testEventCode: cfg.testEventCode || null, fbtraceId: result.fbtrace_id || null };
    } catch (e) {
        await recordStatus(false, e.message, true);
        lastPersisted = 'error';
        throw httpError(e.message, 400);
    }
}

module.exports = {
    isEnabled,
    view,
    save,
    remove,
    revealToken,
    sendTest,
    trackPurchase,
    relay,
    // exported for checks
    _internal: { normPhone, normEmail, normName, normCity, userData, relayEvent },
};
