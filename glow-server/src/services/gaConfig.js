/**
 * Google Analytics (GA4) report connection, managed from the admin panel:
 * Analytics -> Pixel, GTM & GA -> Google Analytics report connection.
 *
 * Only the admin panel is used: GA_PROPERTY_ID / GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY env vars are ignored.
 * Stored in the CourierSettings table under the row "google_analytics" (that table already keeps
 * encrypted integration secrets; the courier screens only read their own rows). The private key is
 * encrypted (AES-256-GCM) and never sent back to the browser except through reveal.
 */
const crypto = require('crypto');
const prisma = require('../utils/db');

const ROW = 'google_analytics';
const CACHE_MS = 60 * 1000;

const httpError = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());

function key() {
    const secret = ['FRAUD_CHECK_SECRET', 'JWT_SECRET', 'BETTER_AUTH_SECRET'].map((k) => clean(process.env[k])).find(Boolean);
    if (!secret) throw httpError('Server secret is missing (JWT_SECRET)', 500);
    return crypto.createHash('sha256').update(`ga-settings:${secret}`).digest();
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

// A pasted key may carry literal "\n" (copied from a .env) or the whole service-account JSON
function normalizeKey(raw) {
    let k = clean(raw);
    if (!k) return '';
    if (k.startsWith('{')) {
        try { k = clean(JSON.parse(k).private_key); } catch { /* not JSON: keep as typed */ }
    }
    return k.replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
}

let cache = null; // { at, row, values }

async function read(force = false) {
    if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache;
    const row = await prisma.courierSetting.findUnique({ where: { courier: ROW } }).catch(() => null);
    let secrets = {};
    if (row?.secrets) {
        try { secrets = decrypt(row.secrets); } catch (e) { console.error('[ga-config] saved key cannot be read:', e.message); }
    }
    const values = {
        propertyId: clean(row?.config?.propertyId),
        clientEmail: clean(row?.config?.clientEmail),
        privateKey: clean(secrets.privateKey),
    };
    cache = { at: Date.now(), row, values, enabled: row ? row.enabled : false };
    return cache;
}

const isComplete = (v) => Boolean(v.propertyId && v.clientEmail && v.privateKey);

/** Values for the GA client, or null when not connected */
async function get() {
    const c = await read();
    return c.enabled && isComplete(c.values) ? c.values : null;
}

const mask = (v) => (v ? `••••${v.replace(/-----[A-Z ]+-----/g, '').replace(/\s/g, '').slice(-6)}` : '');

/** What the admin screen shows (no private key) */
async function view() {
    const c = await read(true);
    return {
        configured: c.enabled && isComplete(c.values),
        propertyId: c.values.propertyId,
        clientEmail: c.values.clientEmail,
        privateKeySet: Boolean(c.values.privateKey),
        privateKeyMasked: mask(c.values.privateKey),
        lastStatus: c.row?.lastStatus || null,
        lastError: c.row?.lastError || null,
        lastTestedAt: c.row?.lastTestedAt || null,
        updatedAt: c.row?.updatedAt || null,
    };
}

/** Save from the admin screen. An empty private key keeps the saved one. */
async function save(body = {}) {
    const current = (await read(true)).values;
    const propertyId = clean(body.propertyId).replace(/^properties\//, '');
    const clientEmail = clean(body.clientEmail);
    const privateKey = normalizeKey(body.privateKey) || current.privateKey;

    if (propertyId && !/^\d{5,20}$/.test(propertyId)) throw httpError('Property ID is the number from GA4 Admin → Property details (digits only, not the G-XXXX measurement ID)');
    if (clientEmail && !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/i.test(clientEmail)) throw httpError('Service account email should end with .iam.gserviceaccount.com');
    if (body.privateKey && !/-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(privateKey)) throw httpError('Private key must include -----BEGIN PRIVATE KEY----- and -----END PRIVATE KEY-----');

    const data = {
        enabled: true,
        config: { propertyId, clientEmail },
        secrets: encrypt({ privateKey }),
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

async function revealKey() {
    return (await read(true)).values.privateKey;
}

async function recordTest(ok, error) {
    await prisma.courierSetting.update({
        where: { courier: ROW },
        data: { lastStatus: ok ? 'ok' : 'error', lastError: ok ? null : String(error || '').slice(0, 500), lastTestedAt: new Date() },
    }).catch(() => {});
}

module.exports = { get, view, save, remove, revealKey, recordTest, httpError };
