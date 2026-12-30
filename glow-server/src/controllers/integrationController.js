// Website Connect — admin side (Settings) and the /api/v1 API the client's website calls.
const crypto = require('crypto');
const prisma = require('../utils/db');
const importer = require('../services/integrations/importer');
const src = require('../services/integrations/sources');

// WP_PLUGIN: our WordPress plugin (WooCommerce or plain WordPress); it works like CUSTOM, the plugin fills its own links
const PLATFORMS = ['WOOCOMMERCE', 'CUSTOM', 'WP_PLUGIN'];
const newKey = (prefix) => `${prefix}_${crypto.randomBytes(24).toString('hex')}`;
const mask = (v) => (v ? `${String(v).slice(0, 6)}••••${String(v).slice(-4)}` : '');
const by = (req) => req.user?.name || req.user?.email || 'Admin';
const fail = (res, code, message) => res.status(code).json({ success: false, message });

function publicView(c) {
    return {
        id: c.id,
        name: c.name,
        platform: c.platform,
        baseUrl: c.baseUrl,
        consumerKey: mask(c.consumerKey),
        consumerSecret: mask(c.consumerSecret),
        hasConsumerSecret: Boolean(c.consumerSecret),
        productsUrl: c.productsUrl,
        ordersUrl: c.ordersUrl,
        authHeader: c.authHeader ? mask(c.authHeader) : '',
        hasAuthHeader: Boolean(c.authHeader),
        apiKey: c.apiKey,
        webhookSecret: c.webhookSecret,
        statusWebhookUrl: c.statusWebhookUrl,
        syncStock: c.syncStock,
        copyImages: c.copyImages,
        pushStatus: c.pushStatus,
        autoOrderSyncMinutes: c.autoOrderSyncMinutes,
        isActive: c.isActive,
        lastProductSyncAt: c.lastProductSyncAt,
        lastOrderSyncAt: c.lastOrderSyncAt,
        lastOrderReceivedAt: c.lastOrderReceivedAt,
        lastError: c.lastError,
        createdAt: c.createdAt,
        progress: importer.progressOf(c.id),
    };
}

function readForm(body, existing) {
    const d = {};
    const s = (v) => (v === undefined ? undefined : String(v ?? '').trim());
    if (body.name !== undefined) d.name = s(body.name);
    if (body.platform !== undefined) d.platform = PLATFORMS.includes(body.platform) ? body.platform : 'WOOCOMMERCE';
    if (body.baseUrl !== undefined) d.baseUrl = s(body.baseUrl).replace(/\/+$/, '');
    // secrets: an empty / masked value keeps the saved one
    for (const k of ['consumerKey', 'consumerSecret', 'authHeader']) {
        const v = s(body[k]);
        if (v !== undefined && v !== '' && !v.includes('••••')) d[k] = v;
        if (body[`clear_${k}`]) d[k] = null;
    }
    for (const k of ['productsUrl', 'ordersUrl', 'statusWebhookUrl']) if (body[k] !== undefined) d[k] = s(body[k]) || null;
    for (const k of ['syncStock', 'copyImages', 'pushStatus', 'isActive']) if (body[k] !== undefined) d[k] = Boolean(body[k]);
    if (body.autoOrderSyncMinutes !== undefined) d.autoOrderSyncMinutes = Math.min(1440, Math.max(0, parseInt(body.autoOrderSyncMinutes) || 0));
    if (body.cloudName !== undefined || body.uploadPreset !== undefined) {
        d.settings = { ...(existing?.settings || {}), cloudName: s(body.cloudName) || existing?.settings?.cloudName, uploadPreset: s(body.uploadPreset) || existing?.settings?.uploadPreset };
    }
    return d;
}

function check(d, isNew) {
    if (isNew && !d.name) return 'Give the connection a name';
    if (d.baseUrl !== undefined && !/^https?:\/\/[^\s]+$/i.test(d.baseUrl)) return 'Website URL must start with https://';
    return null;
}

// ---------------------------------------------------------------- admin
async function list(req, res) {
    const rows = await prisma.storeConnection.findMany({ orderBy: { id: 'asc' } });
    const counts = await prisma.externalLink.groupBy({ by: ['connectionId', 'kind'], _count: { _all: true } });
    const data = rows.map((c) => ({
        ...publicView(c),
        counts: Object.fromEntries(counts.filter((x) => x.connectionId === c.id).map((x) => [x.kind, x._count._all])),
    }));
    res.json({ success: true, data });
}

async function create(req, res) {
    const d = readForm(req.body);
    const err = check(d, true) || (!d.baseUrl && 'Website URL is required');
    if (err) return fail(res, 400, err);
    const row = await prisma.storeConnection.create({
        data: { platform: 'WOOCOMMERCE', ...d, apiKey: newKey('sk'), webhookSecret: newKey('whsec') },
    });
    res.json({ success: true, data: publicView(row), message: 'Connection saved' });
}

async function update(req, res) {
    const id = Number(req.params.id);
    const existing = await prisma.storeConnection.findUnique({ where: { id } });
    if (!existing) return fail(res, 404, 'Connection not found');
    const d = readForm(req.body, existing);
    const err = check(d, false);
    if (err) return fail(res, 400, err);
    const row = await prisma.storeConnection.update({ where: { id }, data: d });
    res.json({ success: true, data: publicView(row), message: 'Connection saved' });
}

async function remove(req, res) {
    const id = Number(req.params.id);
    // products and orders already brought in stay; only the connection and its links go
    await prisma.storeConnection.delete({ where: { id } }).catch(() => null);
    res.json({ success: true, message: 'Connection removed. Products and orders already brought in are kept.' });
}

async function regenerate(req, res) {
    const id = Number(req.params.id);
    const field = req.body.field === 'webhookSecret' ? 'webhookSecret' : 'apiKey';
    const row = await prisma.storeConnection.update({ where: { id }, data: { [field]: newKey(field === 'apiKey' ? 'sk' : 'whsec') } });
    res.json({ success: true, data: publicView(row), message: 'New key made. Put it on the website — the old one stops working now.' });
}

async function test(req, res) {
    const conn = await prisma.storeConnection.findUnique({ where: { id: Number(req.params.id) } });
    if (!conn) return fail(res, 404, 'Connection not found');
    try {
        const r = await src.testConnection(conn);
        await prisma.storeConnection.update({ where: { id: conn.id }, data: { lastError: null } });
        res.json({ success: true, data: r, message: 'Connected to the website' });
    } catch (e) {
        const msg = src.httpError(e);
        await prisma.storeConnection.update({ where: { id: conn.id }, data: { lastError: msg } });
        fail(res, 400, msg);
    }
}

// both syncs run in the background: the page shows progress and the log
async function syncProducts(req, res) {
    const conn = await prisma.storeConnection.findUnique({ where: { id: Number(req.params.id) } });
    if (!conn) return fail(res, 404, 'Connection not found');
    if (importer.progressOf(conn.id).products) return fail(res, 409, 'Product sync is already running');
    importer.syncProducts(conn, { trigger: 'MANUAL', by: by(req) }).catch((e) => console.error('[website-connect] product sync:', e.message));
    res.json({ success: true, message: 'Product sync started' });
}

async function syncOrders(req, res) {
    const conn = await prisma.storeConnection.findUnique({ where: { id: Number(req.params.id) } });
    if (!conn) return fail(res, 404, 'Connection not found');
    if (importer.progressOf(conn.id).orders) return fail(res, 409, 'Order sync is already running');
    const from = req.body.from ? new Date(req.body.from) : undefined;
    if (from && isNaN(from)) return fail(res, 400, 'Wrong date');
    importer.syncOrders(conn, { trigger: 'MANUAL', from }).catch((e) => console.error('[website-connect] order sync:', e.message));
    res.json({ success: true, message: 'Order sync started' });
}

async function logs(req, res) {
    const rows = await prisma.integrationSyncLog.findMany({
        where: { connectionId: Number(req.params.id) },
        orderBy: { createdAt: 'desc' },
        take: 30,
    });
    res.json({ success: true, data: rows });
}

// ---------------------------------------------------------------- /api/v1 (the client's website)
async function apiKeyAuth(req, res, next) {
    const key = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!key) return fail(res, 401, 'x-api-key header is missing');
    const conn = await prisma.storeConnection.findUnique({ where: { apiKey: String(key) } });
    if (!conn || !conn.isActive) return fail(res, 401, 'Wrong or turned-off API key');
    req.connection_ = conn;
    next();
}

async function v1Ping(req, res) {
    res.json({ success: true, connection: req.connection_.name });
}

// the WordPress plugin tells us its own links (status / products / orders) when it is set up
async function v1Register(req, res) {
    const conn = req.connection_;
    const b = req.body || {};
    const url = (v) => (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v.trim()) ? v.trim() : null);
    const mode = b.mode === 'wordpress' ? 'wordpress' : 'woocommerce';
    const data = {
        statusWebhookUrl: url(b.statusWebhookUrl),
        // plain WordPress has no product / order list to read: products live in this admin, orders come from forms
        productsUrl: mode === 'woocommerce' ? url(b.productsUrl) : null,
        ordersUrl: mode === 'woocommerce' ? url(b.ordersUrl) : null,
        authHeader: `X-Store-Admin-Key: ${conn.apiKey}`,
        settings: { ...(conn.settings || {}), pluginMode: mode, pluginVersion: String(b.version || '').slice(0, 20), siteUrl: url(b.siteUrl) },
        lastError: null,
    };
    await prisma.storeConnection.update({ where: { id: conn.id }, data });
    await importer.log(conn, 'STATUS', 'API', {}, `WordPress plugin connected (${mode === 'wordpress' ? 'WordPress' : 'WooCommerce'} mode)`);
    // the plugin keeps the secret to check the status messages we sign
    res.json({ success: true, connection: conn.name, mode, webhookSecret: conn.webhookSecret });
}

// products of this admin, for the WordPress plugin's order form
async function v1Catalog(req, res) {
    const search = String(req.query.search || '').trim();
    const rows = await prisma.product.findMany({
        where: {
            status: true, isArchived: false, deletedAt: null,
            ...(search ? { OR: [{ productName: { contains: search, mode: 'insensitive' } }, { sku: { contains: search, mode: 'insensitive' } }] } : {}),
        },
        select: {
            id: true, productName: true, sku: true, price: true, regularPrice: true, images: true, stockStatus: true,
            productVariants: { select: { id: true, sku: true, price: true, regularPrice: true, attributes: true } },
        },
        orderBy: { productName: 'asc' },
        take: Math.min(500, Math.max(1, parseInt(req.query.limit) || 300)),
    });
    res.json({
        success: true,
        data: rows.map((p) => ({
            id: p.id,
            name: p.productName,
            sku: p.sku,
            price: Number(p.price),
            regularPrice: p.regularPrice ? Number(p.regularPrice) : null,
            image: Array.isArray(p.images) ? p.images[0] || null : null,
            inStock: p.stockStatus !== 'OUT_OF_STOCK',
            variants: p.productVariants.map((v) => ({
                id: v.id, sku: v.sku, price: Number(v.price),
                label: v.attributes && typeof v.attributes === 'object' ? Object.values(v.attributes).filter(Boolean).join(' - ') : v.sku,
            })),
        })),
    });
}

async function v1CreateOrder(req, res) {
    const conn = req.connection_;
    const o = src.normalizeCustomOrder(req.body || {});
    if (!o.externalId) return fail(res, 400, 'id (your order id) is required');
    if (!o.items.length) return fail(res, 400, 'items are required');
    try {
        const r = await importer.importOrder(conn, o, { trigger: 'API' });
        if (r.result === 'skipped') return fail(res, 422, `Order not taken: ${r.reason}`);
        if (r.result === 'created') await importer.log(conn, 'ORDER_IN', 'API', { created: 1 }, `#${o.number} → ${r.orderNumber}`);
        const order = await prisma.onlineOrder.findUnique({ where: { id: r.orderId }, select: { orderNumber: true, status: true, grandTotal: true } });
        res.status(r.result === 'created' ? 201 : 200).json({
            success: true,
            duplicate: r.result === 'exists',
            data: { externalId: o.externalId, orderNumber: order?.orderNumber, status: order?.status, grandTotal: Number(order?.grandTotal || 0) },
        });
    } catch (e) {
        await importer.log(conn, 'ORDER_IN', 'API', { failed: 1 }, e.message, false);
        fail(res, 400, e.message);
    }
}

async function v1GetOrder(req, res) {
    const conn = req.connection_;
    const link = await prisma.externalLink.findUnique({
        where: { connectionId_kind_externalId: { connectionId: conn.id, kind: 'ORDER', externalId: String(req.params.externalId) } },
    });
    if (!link) return fail(res, 404, 'Order not found');
    const o = await prisma.onlineOrder.findUnique({
        where: { id: link.localId },
        select: { orderNumber: true, status: true, grandTotal: true, paidAmount: true, dueAmount: true, shipment: { select: { courier: true, trackingCode: true, consignmentId: true, courierStatus: true } } },
    });
    if (!o) return fail(res, 404, 'Order not found');
    res.json({
        success: true,
        data: {
            externalId: link.externalId, orderNumber: o.orderNumber, status: o.status,
            grandTotal: Number(o.grandTotal), paidAmount: Number(o.paidAmount || 0), dueAmount: Number(o.dueAmount || 0),
            courier: o.shipment?.courier || null, trackingCode: o.shipment?.trackingCode || o.shipment?.consignmentId || null, courierStatus: o.shipment?.courierStatus || null,
        },
    });
}

async function v1UpsertProducts(req, res) {
    const conn = req.connection_;
    const raw = Array.isArray(req.body) ? req.body : req.body?.products || (req.body?.id ? [req.body] : []);
    if (!raw.length) return fail(res, 400, 'Send products: [...]');
    if (raw.length > 200) return fail(res, 400, 'At most 200 products in one call');
    const r = { created: 0, updated: 0, skipped: 0, failed: 0 };
    const errors = [];
    const ctx = { cats: new Map(), by: 'Website API' };
    for (const p of raw.map(src.normalizeCustomProduct)) {
        try {
            r[await importer.upsertProduct(conn, p, ctx)]++;
        } catch (e) {
            r.failed++;
            errors.push({ id: p.externalId, message: e.message });
        }
    }
    await importer.log(conn, 'PRODUCTS', 'API', r, errors.map((e) => `${e.id}: ${e.message}`).join('\n') || null, !r.failed);
    require('../middlewares/publicCache').clear?.();
    res.json({ success: !r.failed, data: r, errors });
}

// WooCommerce webhook: Settings > Advanced > Webhooks, delivery URL /api/v1/webhooks/woocommerce/<id>
async function wooWebhook(req, res) {
    const conn = await prisma.storeConnection.findUnique({ where: { id: Number(req.params.id) } });
    if (!conn || !conn.isActive) return res.status(404).json({ success: false });
    const sig = req.headers['x-wc-webhook-signature'];
    // WooCommerce first sends a ping (webhook_id=..) without a signature: answer it so the webhook stays active
    if (!sig) return res.json({ success: true, ping: true });
    const expected = crypto.createHmac('sha256', conn.webhookSecret).update(req.rawBody || Buffer.from('')).digest('base64');
    const a = Buffer.from(String(sig));
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ success: false, message: 'Bad signature' });

    const topic = String(req.headers['x-wc-webhook-topic'] || '');
    res.json({ success: true }); // answer fast; WooCommerce turns a slow webhook off
    try {
        if (topic.startsWith('order.')) {
            const o = src.normalizeWooOrder(req.body || {});
            const r = await importer.importOrder(conn, o, { trigger: 'WEBHOOK' });
            if (r.result === 'created') await importer.log(conn, 'ORDER_IN', 'WEBHOOK', { created: 1 }, `#${o.number} → ${r.orderNumber}`);
        } else if (topic.startsWith('product.') && topic !== 'product.deleted') {
            const p = await src.wooProduct(conn, req.body || {});
            await importer.upsertProduct(conn, p, { cats: new Map(), by: 'Website webhook' });
            require('../middlewares/publicCache').clear?.();
        }
    } catch (e) {
        // the missed-order sync picks it up on its next run
        await importer.log(conn, topic.startsWith('order.') ? 'ORDER_IN' : 'PRODUCTS', 'WEBHOOK', { failed: 1 }, e.message, false);
    }
}

module.exports = {
    list, create, update, remove, regenerate, test, syncProducts, syncOrders, logs,
    apiKeyAuth, v1Ping, v1Register, v1Catalog, v1CreateOrder, v1GetOrder, v1UpsertProducts, wooWebhook,
};
