/**
 * Courier API settings (Steadfast, Pathao), managed from the admin panel: Courier -> Courier Setup.
 *
 * Values saved there live in the CourierSettings table, secrets encrypted (AES-256-GCM).
 * Only the admin panel is used: STEADFAST_* / PATHAO_* env vars are ignored.
 *
 * Courier services read the settings synchronously through get(); load() refreshes them
 * from the database (on start, every minute, and right after a save).
 */
const crypto = require('crypto');
const axios = require('axios');
const prisma = require('../../utils/db');

const PATHAO_LIVE = 'https://api-hermes.pathao.com';
const PATHAO_SANDBOX = 'https://courier-api-sandbox.pathao.com';
const STEADFAST_URL = 'https://portal.packzy.com/api/v1';

// What the courier bills per parcel (your contract rates). Used to count delivery-charge profit
// until the courier reports the real charge. numeric: must be a number.
const RATE_HELP = 'Your contract rate. Used to estimate the courier bill until the courier reports the real charge.';
const rateFields = (d) => [
    { key: 'rateInsideDhaka', label: 'Courier Charge: Inside Dhaka (৳)', default: d.inside, numeric: true, help: RATE_HELP },
    { key: 'rateSubDhaka', label: 'Courier Charge: Dhaka Sub-area (৳)', default: d.sub, numeric: true, help: 'Savar, Gazipur, Narayanganj, Keraniganj and nearby.' },
    { key: 'rateOutsideDhaka', label: 'Courier Charge: Outside Dhaka (৳)', default: d.outside, numeric: true, help: RATE_HELP },
    { key: 'codChargePercent', label: 'COD Charge (%)', default: d.cod, numeric: true, help: 'Percent of the COD amount the courier keeps. 0 if none.' },
];

// Fields per courier. secret: never sent back to the browser.
const COURIERS = {
    steadfast: {
        name: 'Steadfast',
        fields: [
            { key: 'apiKey', label: 'API Key', secret: true, required: true },
            { key: 'secretKey', label: 'Secret Key', secret: true, required: true },
            { key: 'webhookToken', label: 'Webhook Auth Token (Bearer)', secret: true, help: 'Optional. Put the same token as the Auth Token in Steadfast webhook settings; every webhook is then checked by its signature.' },
            { key: 'baseUrl', label: 'API Base URL', default: STEADFAST_URL },
            ...rateFields({ inside: '60', sub: '100', outside: '120', cod: '1' }),
        ],
    },
    pathao: {
        name: 'Pathao',
        fields: [
            { key: 'clientId', label: 'Client ID', required: true },
            { key: 'clientSecret', label: 'Client Secret', secret: true, required: true },
            { key: 'username', label: 'Merchant Email', required: true },
            { key: 'password', label: 'Merchant Password', secret: true, required: true },
            { key: 'storeId', label: 'Store ID' },
            { key: 'baseUrl', label: 'Environment', default: PATHAO_LIVE, options: [{ value: PATHAO_LIVE, label: 'Live' }, { value: PATHAO_SANDBOX, label: 'Sandbox (testing)' }] },
            ...rateFields({ inside: '60', sub: '100', outside: '120', cod: '1' }),
        ],
    },
};

const httpError = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());
const envOf = (names) => names.map((k) => clean(process.env[k])).find(Boolean) || '';

// ---- encryption
function key() {
    const secret = envOf(['FRAUD_CHECK_SECRET', 'JWT_SECRET', 'BETTER_AUTH_SECRET']);
    if (!secret) throw httpError('Server secret is missing (JWT_SECRET)', 500);
    return crypto.createHash('sha256').update(`courier-settings:${secret}`).digest();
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

// ---- in-memory state: { courier: { values, source: 'admin'|null, enabled, row } }
let state = null;
const versions = {};

function defaults(courier) {
    const values = {};
    for (const f of COURIERS[courier].fields) values[f.key] = f.default || '';
    return values;
}
const complete = (courier, values) => COURIERS[courier].fields.every((f) => !f.required || clean(values[f.key]));

function build(rows) {
    const next = {};
    for (const courier of Object.keys(COURIERS)) {
        const row = rows.find((r) => r.courier === courier);
        if (row) {
            let secrets = {};
            try {
                secrets = decrypt(row.secrets);
            } catch (e) {
                console.error(`[courier-config] ${courier}: saved secrets cannot be read (${e.message})`);
            }
            const values = {};
            for (const f of COURIERS[courier].fields) {
                values[f.key] = clean(f.secret ? secrets[f.key] : row.config?.[f.key]) || f.default || '';
            }
            next[courier] = { values, source: 'admin', enabled: row.enabled, row };
        } else {
            next[courier] = { values: defaults(courier), source: null, enabled: true, row: null };
        }
        const fp = JSON.stringify([next[courier].values, next[courier].enabled]);
        if (state?.[courier] && JSON.stringify([state[courier].values, state[courier].enabled]) !== fp) versions[courier] = (versions[courier] || 0) + 1;
    }
    state = next;
    return state;
}

async function load() {
    const rows = await prisma.courierSetting.findMany().catch((e) => {
        if (!/does not exist/i.test(e.message)) console.error('[courier-config] load:', e.message);
        return [];
    });
    return build(rows);
}

/** Settings of one courier ({} values when disabled). Synchronous: uses the last load. */
function get(courier) {
    if (!state) build([]);
    const s = state[courier];
    if (!s || !s.enabled) return {};
    return s.values;
}
const isConfigured = (courier) => {
    if (!state) build([]);
    const s = state[courier];
    return Boolean(s && s.enabled && complete(courier, s.values));
};
/** Changes whenever the courier's settings change (services use it to drop cached tokens) */
const version = (courier) => versions[courier] || 0;

let timer = null;
function startAutoReload() {
    if (timer) return;
    timer = setInterval(() => load().catch(() => {}), 60 * 1000);
    timer.unref?.();
}

// ---- admin panel
const mask = (v) => (v ? (v.length > 8 ? `••••${v.slice(-4)}` : '••••') : '');

async function list() {
    await load();
    return Object.entries(COURIERS).map(([courier, def]) => {
        const s = state[courier];
        return {
            key: courier,
            name: def.name,
            source: s.source,
            enabled: s.enabled,
            configured: isConfigured(courier),
            lastStatus: s.row?.lastStatus || null,
            lastError: s.row?.lastError || null,
            lastTestedAt: s.row?.lastTestedAt || null,
            fields: def.fields.map((f) => ({
                key: f.key, label: f.label, secret: Boolean(f.secret), required: Boolean(f.required), help: f.help || null, options: f.options || null,
                value: f.secret ? '' : s.values[f.key] || '',
                saved: f.secret ? Boolean(s.values[f.key]) : undefined,
                hint: f.secret ? mask(s.values[f.key]) : undefined,
            })),
        };
    });
}

/** Test the settings with a harmless read-only call */
async function testValues(courier, v) {
    try {
        if (courier === 'steadfast') {
            // Steadfast docs: /ping needs no keys (are we reaching Steadfast at all?),
            // /get_balance is the cheap call that answers 401 when the keys are wrong.
            const base = (v.baseUrl || STEADFAST_URL).replace(/\/+$/, '');
            const ping = await axios.get(`${base}/ping`, { headers: { Accept: 'application/json' }, validateStatus: () => true, timeout: 15000 })
                .catch((e) => ({ status: 0, error: e.message }));
            if (ping.status !== 200 || ping.data?.message !== 'pong') {
                return { ok: false, message: `Cannot reach the Steadfast API at ${base} (${ping.error || `answered ${ping.status}`}). Check the API Base URL.` };
            }
            const res = await axios.get(`${base}/get_balance`, {
                headers: { 'Api-Key': v.apiKey, 'Secret-Key': v.secretKey, Accept: 'application/json' },
                validateStatus: (s) => s < 500, timeout: 15000,
            });
            if (res.status !== 200 || res.data?.status !== 200) {
                const SteadfastService = require('./steadfastService');
                return { ok: false, message: SteadfastService.explain(res.status === 200 ? res.data?.status || 500 : res.status, res.data) };
            }
            require('./index').getCourierService('STEADFAST').clearAuthPause();
            return { ok: true, message: `Connected · balance ৳${res.data.current_balance}` };
        }
        if (courier === 'pathao') {
            const base = (v.baseUrl || PATHAO_SANDBOX).replace(/\/$/, '');
            const res = await axios.post(`${base}/aladdin/api/v1/issue-token`, {
                client_id: v.clientId, client_secret: v.clientSecret, username: v.username, password: v.password, grant_type: 'password',
            }, { headers: { Accept: 'application/json' }, maxRedirects: 0, validateStatus: (s) => s < 500, timeout: 15000 });
            if (!res.data?.access_token) return { ok: false, message: res.data?.message || 'Client ID, secret, email or password is wrong' };
            if (v.storeId) {
                const stores = await axios.get(`${base}/aladdin/api/v1/stores`, {
                    headers: { Authorization: `Bearer ${res.data.access_token}`, Accept: 'application/json' }, validateStatus: (s) => s < 500, timeout: 15000,
                });
                const list = stores.data?.data?.data || [];
                if (list.length && !list.some((s) => String(s.store_id) === String(v.storeId))) {
                    return { ok: false, message: `Store ID ${v.storeId} is not in this Pathao account (${list.map((s) => `${s.store_id} ${s.store_name}`).join(', ')})` };
                }
            }
            return { ok: true, message: base === PATHAO_LIVE ? 'Connected (Live)' : 'Connected (Sandbox)' };
        }
        return { ok: false, message: 'Unknown courier' };
    } catch (e) {
        return { ok: false, message: e.message || 'Could not connect' };
    }
}

/**
 * Save from the admin panel, then test. A blank secret keeps the current one
 * (the saved value).
 */
async function save(courier, body = {}) {
    const def = COURIERS[courier];
    if (!def) throw httpError('Unknown courier', 404);
    await load();
    const current = state[courier].values;
    const config = {};
    const secrets = {};
    for (const f of def.fields) {
        let v = clean(body[f.key]);
        if (!v && f.secret) v = clean(current[f.key]);
        if (!v && !f.secret && body[f.key] === undefined) v = clean(current[f.key]);
        if (f.options && v && !f.options.some((o) => o.value === v)) throw httpError(`${f.label}: choose one of the options`);
        if (f.key === 'baseUrl' && v && !/^https:\/\//.test(v)) throw httpError(`${f.label} must start with https://`);
        if (f.numeric && v && (!Number.isFinite(Number(v)) || Number(v) < 0)) throw httpError(`${f.label} must be a number (0 or more)`);
        if (f.required && !v) throw httpError(`${def.name}: ${f.label} is required`);
        if (f.secret) secrets[f.key] = v;
        else config[f.key] = v;
    }
    const enabled = body.enabled === undefined ? true : Boolean(body.enabled);
    const result = enabled ? await testValues(courier, { ...config, ...secrets }) : { ok: null, message: 'Disabled' };
    const data = {
        enabled, config, secrets: encrypt(secrets),
        lastStatus: result.ok === null ? null : result.ok ? 'ok' : 'error',
        lastError: result.ok === false ? result.message : null,
        lastTestedAt: new Date(),
    };
    await prisma.courierSetting.upsert({ where: { courier }, create: { courier, ...data }, update: data });
    await load();
    return result;
}

async function test(courier) {
    if (!COURIERS[courier]) throw httpError('Unknown courier', 404);
    await load();
    if (!isConfigured(courier)) throw httpError(`${COURIERS[courier].name} is not set up yet`);
    const result = await testValues(courier, state[courier].values);
    if (state[courier].source === 'admin') {
        await prisma.courierSetting.update({
            where: { courier },
            data: { lastStatus: result.ok ? 'ok' : 'error', lastError: result.ok ? null : result.message, lastTestedAt: new Date() },
        }).catch(() => {});
    }
    return result;
}

/** Safe status for courier pages (no keys): is it set up, live or sandbox, last test */
async function status() {
    await load();
    return Object.entries(COURIERS).map(([courier, def]) => {
        const s = state[courier];
        const base = clean(s.values.baseUrl).replace(/\/+$/, '');
        return {
            key: courier,
            name: def.name,
            configured: isConfigured(courier),
            mode: courier === 'pathao' ? (base === PATHAO_SANDBOX ? 'sandbox' : 'live') : 'live',
            lastStatus: s.row?.lastStatus || null,
            lastError: s.row?.lastError || null,
            lastTestedAt: s.row?.lastTestedAt || null,
        };
    });
}

async function remove(courier) {
    if (!COURIERS[courier]) throw httpError('Unknown courier', 404);
    await prisma.courierSetting.deleteMany({ where: { courier } });
    await load();
}

module.exports = { COURIERS, PATHAO_LIVE, PATHAO_SANDBOX, STEADFAST_URL, load, get, isConfigured, version, startAutoReload, list, status, save, test, remove };
