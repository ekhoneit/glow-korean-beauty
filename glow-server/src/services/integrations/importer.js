// Website Connect: brings the client's products and orders into this admin, and tells their site when an order moves.
// Nothing here changes how the admin already works: orders go through the same createOrder (follow-up task,
// distribution, fraud check, stock), products become normal products. The link table remembers which is which,
// so a product / order is never brought in twice.
const crypto = require('crypto');
const axios = require('axios');
const prisma = require('../../utils/db');
const { generateNumber } = require('../../utils/generateNumber');
const { generateCategoryCode } = require('../../utils/generateCategoryCode');
const { setStockContext } = require('../../utils/stockContext');
const src = require('./sources');

const { num, str } = src;

// ---------------------------------------------------------------- run state (one sync per connection at a time)
const running = new Map(); // `${id}:${type}` -> { done, total, startedAt }
const progressOf = (id) => ({
    products: running.get(`${id}:PRODUCTS`) || null,
    orders: running.get(`${id}:ORDERS`) || null,
});

async function log(conn, type, trigger, r, message, ok = true) {
    await prisma.integrationSyncLog.create({
        data: {
            connectionId: conn.id, type, trigger, ok,
            created: r?.created || 0, updated: r?.updated || 0, skipped: r?.skipped || 0, failed: r?.failed || 0,
            message: message ? String(message).slice(0, 1500) : null,
        },
    }).catch(() => {});
}

// ---------------------------------------------------------------- helpers
const getLink = (connectionId, kind, externalId) =>
    prisma.externalLink.findUnique({ where: { connectionId_kind_externalId: { connectionId, kind, externalId: String(externalId) } } });

const saveLink = (connectionId, kind, externalId, localId, extra = {}) =>
    prisma.externalLink.upsert({
        where: { connectionId_kind_externalId: { connectionId, kind, externalId: String(externalId) } },
        update: { localId, ...extra },
        create: { connectionId, kind, externalId: String(externalId), localId, ...extra },
    });

function slugBase(name, fallback) {
    const s = str(name).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    return s || fallback;
}
async function uniqueSlug(name, fallback) {
    const base = slugBase(name, fallback);
    for (let i = 0; i < 200; i++) {
        const slug = i ? `${base}-${i + 1}` : base;
        const hit = await prisma.product.findUnique({ where: { slug }, select: { id: true } });
        if (!hit) return slug;
    }
    return `${base}-${Date.now()}`;
}
async function uniqueVariantSku(sku, fallback, ownProductId) {
    let s = str(sku) || fallback;
    for (let i = 0; i < 50; i++) {
        const cand = i ? `${s}-${i + 1}` : s;
        const hit = await prisma.productVariant.findUnique({ where: { sku: cand }, select: { productId: true } });
        if (!hit || hit.productId === ownProductId) return cand;
    }
    return `${s}-${Date.now()}`;
}

// main category > category > sub category from the site's category path (one level is used for all three, like the admin does)
async function ensureSubCategory(path, cache) {
    const names = (path || []).map(str).filter(Boolean);
    if (!names.length) return null;
    const key = names.join(' > ').toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const mainName = names[0];
    const catName = names[1] || names[0];
    const subName = names[2] || names[1] || names[0];

    let main = await prisma.mainCategory.findFirst({ where: { name: { equals: mainName, mode: 'insensitive' } } });
    if (!main) main = await prisma.mainCategory.create({ data: { code: await generateCategoryCode('mainCategory', 'A'), name: mainName, image: '' } });
    let cat = await prisma.category.findFirst({ where: { mainCategoryId: main.id, name: { equals: catName, mode: 'insensitive' } } });
    if (!cat) cat = await prisma.category.create({ data: { code: await generateCategoryCode('category', 'B'), name: catName, image: '', mainCategoryId: main.id } });
    let sub = await prisma.subCategory.findFirst({ where: { categoryId: cat.id, name: { equals: subName, mode: 'insensitive' } } });
    if (!sub) sub = await prisma.subCategory.create({ data: { code: await generateCategoryCode('subCategory', 'C'), name: subName, categoryId: cat.id } });
    cache.set(key, sub.id);
    return sub.id;
}

// copy a picture to our Cloudinary (unsigned preset) so the product keeps it even if the old site goes away.
// The saved link asks Cloudinary for a light WebP (max 1200px, auto quality) of at most 200 KB.
const MAX_IMAGE_BYTES = 200 * 1024;
const WEBP_STEPS = [
    'f_webp,q_auto:good,c_limit,w_1200',
    'f_webp,q_auto:eco,c_limit,w_1200',
    'f_webp,q_auto:eco,c_limit,w_1000',
    'f_webp,q_auto:low,c_limit,w_800',
];

async function sizeOf(url) {
    try {
        const r = await axios.head(url, { timeout: 30000 });
        return Number(r.headers['content-length']) || null;
    } catch {
        return null;
    }
}

// the first WebP step that is 200 KB or less (Cloudinary makes each one the first time it is asked for)
async function lightWebp(secureUrl) {
    if (!secureUrl.includes('/image/upload/')) return secureUrl;
    let last = secureUrl;
    for (const step of WEBP_STEPS) {
        last = secureUrl.replace('/image/upload/', `/image/upload/${step}/`);
        const bytes = await sizeOf(last);
        if (bytes !== null && bytes <= MAX_IMAGE_BYTES) return last;
        if (bytes === null) return last; // size unknown: the light link is still far smaller than the original
    }
    return last;
}

async function copyImage(url, conn) {
    const cfg = conn.settings || {};
    if (!url || !conn.copyImages || !cfg.cloudName || !cfg.uploadPreset || !/^https?:\/\//i.test(url)) return url;
    try {
        const form = new URLSearchParams({ file: url, upload_preset: cfg.uploadPreset });
        const { data } = await axios.post(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`, form, { timeout: 60000 });
        return data.secure_url ? await lightWebp(data.secure_url) : url;
    } catch {
        return url;
    }
}

// ---------------------------------------------------------------- products
async function upsertProduct(conn, p, ctx) {
    if (!p.externalId || !p.name) return 'skipped';
    const link = await getLink(conn.id, 'PRODUCT', p.externalId);
    let product = link ? await prisma.product.findUnique({ where: { id: link.localId }, include: { productVariants: true } }) : null;
    // already in the admin with the same SKU (store set up by hand before): connect it instead of making a copy
    if (!product && p.sku) product = await prisma.product.findFirst({ where: { sku: p.sku, deletedAt: null }, include: { productVariants: true } });

    const isVariant = p.variants.length > 0;
    const prices = isVariant ? p.variants.map((v) => v.salePrice).filter((x) => x > 0) : [];
    const salePrice = isVariant && prices.length ? Math.min(...prices) : p.salePrice;
    const regular = isVariant ? Math.max(salePrice, ...p.variants.filter((v) => v.salePrice === salePrice).map((v) => v.regularPrice)) : p.regularPrice;
    const stock = isVariant ? p.variants.reduce((s, v) => s + (v.stock ?? 0), 0) : p.stock;

    // pictures: copied once; a re-sync copies again only when the site's pictures changed
    const srcList = p.images.slice(0, 10);
    const oldMeta = link?.meta || {};
    let images;
    if (!product || JSON.stringify(oldMeta.src || []) !== JSON.stringify(srcList)) {
        images = [];
        for (const u of srcList) images.push(await copyImage(u, conn));
    }

    // variant pictures: copied (outside the transaction) only for variants not brought in before
    const variantImages = {};
    for (const v of p.variants) {
        if (!v.image) continue;
        const known = await getLink(conn.id, 'VARIANT', v.externalId);
        if (!known) variantImages[v.externalId] = await copyImage(v.image, conn);
    }

    const subCategoryId = await ensureSubCategory(p.categoryPath, ctx.cats);
    const by = ctx.by || 'Website sync';
    let created = false;

    await prisma.$transaction(async (tx) => {
        await setStockContext(tx, { type: 'ADJUSTMENT', refType: 'integration', refLabel: `Website sync (${conn.name})`, by });
        const base = {
            productName: p.name,
            description: p.description || null,
            price: salePrice,
            regularPrice: regular > salePrice ? regular : null,
            productType: isVariant ? 'variant' : 'single',
            stockStatus: p.inStock || (stock ?? 0) > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK',
            ...(images && images.length ? { images } : {}),
        };
        if (!product) {
            product = await tx.product.create({
                data: {
                    ...base,
                    slug: await uniqueSlug(p.name, `product-${conn.id}-${p.externalId}`),
                    sku: p.sku || null,
                    sellingType: 'retail',
                    quantity: stock ?? 0,
                    images: images || [],
                    subCategoryId,
                    status: p.published,
                },
                include: { productVariants: true },
            });
            created = true;
        } else {
            product = await tx.product.update({
                where: { id: product.id },
                data: {
                    ...base,
                    ...(conn.syncStock && stock !== null && !isVariant ? { quantity: stock } : {}),
                    ...(!product.subCategoryId && subCategoryId ? { subCategoryId } : {}),
                    ...(!product.sku && p.sku ? { sku: p.sku } : {}),
                },
                include: { productVariants: true },
            });
        }

        for (const v of p.variants) {
            const vLink = await tx.externalLink.findUnique({ where: { connectionId_kind_externalId: { connectionId: conn.id, kind: 'VARIANT', externalId: v.externalId } } });
            let local = vLink ? product.productVariants.find((x) => x.id === vLink.localId) : null;
            if (!local && v.sku) local = product.productVariants.find((x) => x.sku === v.sku);
            const data = {
                price: v.salePrice,
                regularPrice: v.regularPrice > v.salePrice ? v.regularPrice : null,
                attributes: v.attributes,
                ...(variantImages[v.externalId] && (!local || !local.image) ? { image: variantImages[v.externalId] } : {}),
            };
            if (local) {
                await tx.productVariant.update({ where: { id: local.id }, data: { ...data, ...(conn.syncStock && v.stock !== null ? { quantity: v.stock } : {}) } });
            } else {
                local = await tx.productVariant.create({
                    data: { ...data, productId: product.id, sku: await uniqueVariantSku(v.sku, `${p.sku || `W${conn.id}-${p.externalId}`}-${v.externalId}`, product.id), quantity: v.stock ?? 0 },
                });
            }
            await tx.externalLink.upsert({
                where: { connectionId_kind_externalId: { connectionId: conn.id, kind: 'VARIANT', externalId: v.externalId } },
                update: { localId: local.id },
                create: { connectionId: conn.id, kind: 'VARIANT', externalId: v.externalId, localId: local.id },
            });
        }
    }, { timeout: 60000 });

    await saveLink(conn.id, 'PRODUCT', p.externalId, product.id, { meta: { src: srcList } });
    return created ? 'created' : 'updated';
}

/** bring every product of the site in (runs in the background; progress via progressOf) */
async function syncProducts(conn, { trigger = 'MANUAL', by } = {}) {
    const key = `${conn.id}:PRODUCTS`;
    if (running.has(key)) throw new Error('Product sync is already running');
    const state = { done: 0, total: null, startedAt: new Date() };
    running.set(key, state);
    const r = { created: 0, updated: 0, skipped: 0, failed: 0 };
    const errors = [];
    const ctx = { cats: new Map(), by };
    try {
        await src.eachProduct(conn, async (list, total) => {
            if (total) state.total = total;
            for (const p of list) {
                try {
                    r[await upsertProduct(conn, p, ctx)]++;
                } catch (e) {
                    r.failed++;
                    if (errors.length < 10) errors.push(`${p.name || p.externalId}: ${e.message}`);
                }
                state.done++;
            }
        });
        await prisma.storeConnection.update({ where: { id: conn.id }, data: { lastProductSyncAt: new Date(), lastError: null } });
        await log(conn, 'PRODUCTS', trigger, r, errors.join('\n') || null, r.failed === 0);
        require('../../middlewares/publicCache').clear?.();
        return r;
    } catch (e) {
        const msg = src.httpError(e);
        await prisma.storeConnection.update({ where: { id: conn.id }, data: { lastError: msg } }).catch(() => {});
        await log(conn, 'PRODUCTS', trigger, r, msg, false);
        throw new Error(msg);
    } finally {
        running.delete(key);
    }
}

// ---------------------------------------------------------------- orders
// WooCommerce orders in these states are real orders; pending = waiting for online payment, failed / cancelled = not an order
const SKIP_WOO = new Set(['pending', 'failed', 'cancelled', 'refunded', 'trash', 'checkout-draft', 'draft']);
const SKIP_CUSTOM = new Set(['cancelled', 'canceled', 'failed', 'draft', 'pending_payment', 'abandoned']);
const shouldImport = (conn, o) => !(conn.platform === 'WOOCOMMERCE' ? SKIP_WOO : SKIP_CUSTOM).has(str(o.status).toLowerCase());

const localPhone = (p) => {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('880')) d = d.slice(2);
    if (d.length === 10 && d.startsWith('1')) d = `0${d}`;
    return d;
};

// the product (and variant) here for one order line; a line we do not know becomes a hidden product so the order is not lost
async function resolveLine(conn, it) {
    let productId = null;
    let productVariantId = null;
    // picked from this admin's catalog (WordPress plugin order form)
    if (it.localVariantId) {
        const v = await prisma.productVariant.findUnique({ where: { id: it.localVariantId }, select: { id: true, productId: true } });
        if (v) { productVariantId = v.id; productId = v.productId; }
    }
    if (!productId && it.localProductId) {
        const p = await prisma.product.findFirst({ where: { id: it.localProductId, deletedAt: null }, select: { id: true } });
        if (p) productId = p.id;
    }
    if (it.externalVariantId) {
        const l = await getLink(conn.id, 'VARIANT', it.externalVariantId);
        if (l) {
            const v = await prisma.productVariant.findUnique({ where: { id: l.localId }, select: { id: true, productId: true } });
            if (v) { productVariantId = v.id; productId = v.productId; }
        }
    }
    if (!productId && it.externalProductId) {
        const l = await getLink(conn.id, 'PRODUCT', it.externalProductId);
        if (l) {
            const p = await prisma.product.findUnique({ where: { id: l.localId }, select: { id: true } });
            if (p) productId = p.id;
        }
    }
    if (!productId && it.sku) {
        const v = await prisma.productVariant.findUnique({ where: { sku: it.sku }, select: { id: true, productId: true } });
        if (v) { productVariantId = v.id; productId = v.productId; }
        else {
            const p = await prisma.product.findFirst({ where: { sku: it.sku, deletedAt: null }, select: { id: true } });
            if (p) productId = p.id;
        }
    }
    // a form that only has the product name (WordPress forms)
    if (!productId && it.name && !it.externalProductId) {
        const p = await prisma.product.findFirst({ where: { productName: { equals: it.name, mode: 'insensitive' }, deletedAt: null }, select: { id: true } });
        if (p) productId = p.id;
    }
    if (!productId) {
        const p = await prisma.product.create({
            data: {
                slug: await uniqueSlug(it.name, `product-${conn.id}-${it.externalProductId || Date.now()}`),
                sku: it.sku || null,
                productName: it.name || `Product ${it.externalProductId || ''}`.trim(),
                sellingType: 'retail',
                price: it.unitPrice,
                quantity: 0,
                images: [],
                status: false,
            },
            select: { id: true },
        });
        productId = p.id;
        if (it.externalProductId) await saveLink(conn.id, 'PRODUCT', it.externalProductId, p.id);
    }
    return { productId, productVariantId };
}

// run the admin's own createOrder, so the order gets the same follow-up task, distribution, fraud check and stock
function runCreateOrder(body) {
    const { createOrder } = require('../../controllers/onlineOrderController');
    return new Promise((resolve) => {
        const res = {
            statusCode: 200,
            status(c) { this.statusCode = c; return this; },
            json(obj) { resolve({ status: this.statusCode, body: obj }); return this; },
            send(obj) { resolve({ status: this.statusCode, body: obj }); return this; },
            setHeader() {}, set() { return this; },
        };
        const req = { body, headers: { 'user-agent': 'website-connect' }, externalOrder: true, user: null, ip: '', socket: {} };
        createOrder(req, res).catch((e) => resolve({ status: 500, body: { message: e.message } }));
    });
}

/** one order from the site; returns { result: created|exists|skipped, orderNumber } */
async function importOrder(conn, o, { trigger = 'AUTO' } = {}) {
    if (!o.externalId) return { result: 'skipped', reason: 'no order id' };
    const old = await getLink(conn.id, 'ORDER', o.externalId);
    if (old) return { result: 'exists', orderId: old.localId };
    if (!shouldImport(conn, o)) return { result: 'skipped', reason: `status ${o.status}` };
    if (!o.items.length) return { result: 'skipped', reason: 'no items' };
    const phone = localPhone(o.customer.phone);
    if (phone.length < 10) throw new Error(`Order ${o.number}: no valid mobile number`);

    // customer by mobile; the delivery address of this order is its own
    let customer = await prisma.customer.findFirst({ where: { phone } });
    if (!customer) {
        customer = await prisma.customer.create({
            data: { customerCode: await generateNumber('CUSTOMER'), fullName: o.customer.name, phone, status: true },
        });
    }
    const city = o.address.city || o.address.district || 'Dhaka';
    const address = await prisma.customerAddress.create({
        data: {
            customerId: customer.id,
            recipientName: o.customer.name,
            phoneNumber: phone,
            address: o.address.address || city,
            upazila: o.address.city || city,
            district: o.address.district || city,
            division: o.address.district || city,
            city,
            country: 'Bangladesh',
            type: 'Home',
        },
    });

    const items = [];
    let pricedHere = false;
    for (const it of o.items) {
        const { productId, productVariantId } = await resolveLine(conn, it);
        let unit = it.unitPrice;
        // no price sent (WordPress form): the product's price in this admin
        if (!(unit > 0)) {
            const v = productVariantId ? await prisma.productVariant.findUnique({ where: { id: productVariantId }, select: { price: true } }) : null;
            const p = v ? null : await prisma.product.findUnique({ where: { id: productId }, select: { price: true } });
            unit = num(v?.price ?? p?.price);
            pricedHere = true;
        }
        items.push({
            productId, productVariantId, sku: it.sku || null,
            quantity: it.quantity, unitPrice: unit, price: unit,
            discount: 0, tax: 0, lineTotal: Math.round(unit * it.quantity * 100) / 100,
        });
    }
    const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
    const grand = o.total > 0 && !pricedHere ? o.total : Math.max(0, subtotal + o.shippingCost - o.discount);
    const paid = o.paid ? grand : 0;
    // what the customer wrote at checkout + where the order came from (internal note: never sent to the courier)
    const note = [`[Website: ${conn.name} #${o.number}]`, o.note ? `Customer note: ${o.note}` : ''].filter(Boolean).join('\n');

    const r = await runCreateOrder({
        customerId: customer.id,
        shippingAddressId: address.id,
        orderDate: o.date && !isNaN(o.date) ? o.date.toISOString() : undefined,
        totalAmount: subtotal,
        discount: Math.max(0, Math.round((subtotal + o.shippingCost - grand) * 100) / 100),
        shippingCost: o.shippingCost,
        grandTotal: grand,
        paidAmount: paid,
        dueAmount: Math.max(0, grand - paid),
        paymentMethod: o.paymentMethod,
        status: 'Pending',
        orderSource: 'WEBSITE',
        note,
        items,
    });
    if (r.status >= 300 || !r.body?.data?.id) throw new Error(`Order ${o.number}: ${r.body?.message || 'could not be created'}`);
    const order = r.body.data;
    await saveLink(conn.id, 'ORDER', o.externalId, order.id, { externalNumber: o.number, lastStatusSent: 'Pending' });
    await prisma.storeConnection.update({ where: { id: conn.id }, data: { lastOrderReceivedAt: new Date() } }).catch(() => {});
    return { result: 'created', orderId: order.id, orderNumber: order.orderNumber };
}

/** orders the site has that the admin missed (from `from`, default: last sync minus 1 hour) */
async function syncOrders(conn, { trigger = 'MANUAL', from } = {}) {
    const key = `${conn.id}:ORDERS`;
    if (running.has(key)) throw new Error('Order sync is already running');
    const state = { done: 0, total: null, startedAt: new Date() };
    running.set(key, state);
    const startedAt = new Date();
    const since = from ? new Date(from) : new Date((conn.lastOrderSyncAt || conn.createdAt).getTime() - 60 * 60 * 1000);
    const r = { created: 0, updated: 0, skipped: 0, failed: 0 };
    const errors = [];
    try {
        await src.eachOrder(conn, since, async (list) => {
            for (const o of list) {
                try {
                    const x = await importOrder(conn, o, { trigger });
                    if (x.result === 'created') r.created++;
                    else r.skipped++;
                } catch (e) {
                    r.failed++;
                    if (errors.length < 10) errors.push(e.message);
                }
                state.done++;
            }
        });
        // a failed order is tried again next time: the sync point stays before it
        await prisma.storeConnection.update({
            where: { id: conn.id },
            data: { ...(r.failed ? {} : { lastOrderSyncAt: startedAt }), lastError: r.failed ? errors[0] : null },
        });
        if (r.created || r.failed || trigger === 'MANUAL') await log(conn, 'ORDERS', trigger, r, errors.join('\n') || null, r.failed === 0);
        return r;
    } catch (e) {
        const msg = src.httpError(e);
        await prisma.storeConnection.update({ where: { id: conn.id }, data: { lastError: msg } }).catch(() => {});
        await log(conn, 'ORDERS', trigger, r, msg, false);
        throw new Error(msg);
    } finally {
        running.delete(key);
    }
}

// ---------------------------------------------------------------- status back to the site
// our status -> WooCommerce status (statusMap on the connection overrides it)
const WOO_STATUS = { Confirmed: 'processing', Hold: 'on-hold', Delivered: 'completed', Cancelled: 'cancelled', Returned: 'cancelled' };

const sign = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex');

async function pushStatuses(conn) {
    if (!conn.pushStatus) return { sent: 0 };
    const links = await prisma.externalLink.findMany({
        where: { connectionId: conn.id, kind: 'ORDER', updatedAt: { gte: new Date(Date.now() - 90 * 86400000) } },
        select: { id: true, externalId: true, localId: true, lastStatusSent: true, externalNumber: true },
    });
    if (!links.length) return { sent: 0 };
    const orders = await prisma.onlineOrder.findMany({
        where: { id: { in: links.map((l) => l.localId) } },
        select: { id: true, orderNumber: true, status: true, shipment: { select: { trackingCode: true, courier: true, consignmentId: true } } },
    });
    const byId = new Map(orders.map((o) => [o.id, o]));
    const map = { ...WOO_STATUS, ...(conn.statusMap || {}) };
    let sent = 0;
    const errors = [];
    for (const l of links) {
        const o = byId.get(l.localId);
        if (!o || o.status === l.lastStatusSent) continue;
        try {
            if (conn.platform === 'WOOCOMMERCE') {
                const target = map[o.status];
                if (target) {
                    const tracking = o.shipment?.trackingCode || o.shipment?.consignmentId;
                    await src.setWooOrderStatus(conn, l.externalId, target, `Admin: ${o.status}${tracking ? ` — tracking ${tracking}` : ''}`);
                }
            } else if (conn.statusWebhookUrl) {
                const body = JSON.stringify({
                    event: 'order.status_changed',
                    externalId: l.externalId,
                    orderNumber: o.orderNumber,
                    status: o.status,
                    previousStatus: l.lastStatusSent,
                    courier: o.shipment?.courier || null,
                    trackingCode: o.shipment?.trackingCode || o.shipment?.consignmentId || null,
                    at: new Date().toISOString(),
                });
                await axios.post(conn.statusWebhookUrl, body, {
                    timeout: 20000,
                    headers: { 'Content-Type': 'application/json', 'X-Signature': sign(conn.webhookSecret, body) },
                });
            }
            await prisma.externalLink.update({ where: { id: l.id }, data: { lastStatusSent: o.status } });
            sent++;
        } catch (e) {
            if (errors.length < 5) errors.push(`#${l.externalNumber || l.externalId}: ${src.httpError(e)}`);
        }
    }
    if (sent || errors.length) await log(conn, 'STATUS', 'AUTO', { updated: sent, failed: errors.length }, errors.join('\n') || null, !errors.length);
    return { sent, errors };
}

// shipment select may not have every field on older databases: keep the select to what exists
async function safePushStatuses(conn) {
    try {
        return await pushStatuses(conn);
    } catch (e) {
        if (/Unknown field|Unknown argument/.test(e.message)) return { sent: 0 };
        throw e;
    }
}

// ---------------------------------------------------------------- background: missed orders + status, every minute
let ticking = false;
async function tick() {
    if (ticking) return;
    ticking = true;
    try {
        const conns = await prisma.storeConnection.findMany({ where: { isActive: true } });
        for (const conn of conns) {
            // a site without an order list (plain WordPress / API-only) sends its orders itself: nothing to read
            const canRead = conn.platform === 'WOOCOMMERCE' || Boolean(conn.ordersUrl);
            const due = canRead && conn.autoOrderSyncMinutes > 0 &&
                (!conn.lastOrderSyncAt || Date.now() - conn.lastOrderSyncAt.getTime() >= conn.autoOrderSyncMinutes * 60000);
            if (due && !running.has(`${conn.id}:ORDERS`)) await syncOrders(conn, { trigger: 'AUTO' }).catch(() => {});
            await safePushStatuses(conn).catch(() => {});
        }
    } finally {
        ticking = false;
    }
}

function start() {
    if (process.env.INTEGRATION_SYNC === 'off') return console.log('[website-connect] background sync off');
    setTimeout(tick, 90 * 1000);
    setInterval(tick, 60 * 1000);
    console.log('[website-connect] missed-order sync + status updates every minute');
}

module.exports = { syncProducts, syncOrders, importOrder, upsertProduct, pushStatuses: safePushStatuses, progressOf, start, sign, log, localPhone };
