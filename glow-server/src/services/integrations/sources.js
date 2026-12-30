// Reading products / orders from the client's own website, in one shape for both kinds of site:
//   WOOCOMMERCE: the WooCommerce REST API (wp-json/wc/v3) with the store's consumer key + secret
//   CUSTOM:      any site (Next.js / Node / PHP ...) that gives its products / orders as JSON (contract in the Bangla manual)
const axios = require('axios');

const PER_PAGE = 100;
const MAX_PAGES = 500;
const num = (v) => {
    const n = parseFloat(String(v ?? '').replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
};
const str = (v) => (v === undefined || v === null ? '' : String(v)).trim();
const stripHtml = (h) => str(h).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');
const trimSlash = (u) => str(u).replace(/\/+$/, '');

// ---------------------------------------------------------------- HTTP
function wooClient(conn) {
    const base = trimSlash(conn.baseUrl);
    return async (path, { method = 'GET', params = {}, data } = {}) => {
        const res = await axios({
            method,
            url: `${base}/wp-json/wc/v3${path}`,
            // the key in the query works on hosts that drop the Authorization header
            params: { ...params, consumer_key: conn.consumerKey, consumer_secret: conn.consumerSecret },
            data,
            timeout: 45000,
            headers: { 'User-Agent': 'StoreAdmin-Connect/1.0', Accept: 'application/json' },
        });
        return res;
    };
}

function customHeaders(conn) {
    const h = { 'User-Agent': 'StoreAdmin-Connect/1.0', Accept: 'application/json' };
    const raw = str(conn.authHeader);
    if (raw) {
        const i = raw.indexOf(':');
        if (i > 0) h[raw.slice(0, i).trim()] = raw.slice(i + 1).trim();
        else h.Authorization = raw;
    }
    return h;
}

async function customGet(conn, url, params) {
    const res = await axios.get(url, { params, timeout: 45000, headers: customHeaders(conn) });
    const d = res.data;
    const list = Array.isArray(d) ? d : d?.data || d?.products || d?.orders || d?.items || [];
    return Array.isArray(list) ? list : [];
}

const httpError = (e) => {
    const s = e.response?.status;
    const m = e.response?.data?.message || e.response?.data?.error || e.message;
    if (s === 401 || s === 403) return `Website refused the key (${s}): ${m}`;
    if (s === 404) return `Address not found (404) — check the website URL / API path: ${m}`;
    return s ? `Website answered ${s}: ${m}` : m;
};

// ---------------------------------------------------------------- normalizers
// product: { externalId, name, sku, description, regularPrice, salePrice, stock, inStock, images[], categoryPath[], published, variants[] }
function normalizeCustomProduct(p) {
    const imgs = (Array.isArray(p.images) ? p.images : [p.image || p.thumbnail].filter(Boolean))
        .map((i) => (typeof i === 'string' ? i : i?.src || i?.url))
        .filter(Boolean);
    const cats = Array.isArray(p.categories) ? p.categories.map((c) => (typeof c === 'string' ? c : c?.name)).filter(Boolean) : [];
    const categoryPath = Array.isArray(p.categoryPath) ? p.categoryPath : p.category ? [typeof p.category === 'string' ? p.category : p.category.name] : cats.slice(0, 1);
    const regular = num(p.regularPrice ?? p.regular_price ?? p.mrp ?? p.price);
    const sale = num(p.salePrice ?? p.sale_price ?? p.discountPrice ?? p.price);
    const variants = (Array.isArray(p.variants) ? p.variants : []).map((v) => {
        const vr = num(v.regularPrice ?? v.regular_price ?? v.price);
        const vs = num(v.salePrice ?? v.sale_price ?? v.price);
        return {
            externalId: str(v.id ?? v._id ?? v.sku),
            sku: str(v.sku),
            regularPrice: Math.max(vr, vs),
            salePrice: vs || vr,
            stock: v.stock === undefined || v.stock === null ? null : Math.max(0, parseInt(v.stock) || 0),
            attributes: v.attributes && typeof v.attributes === 'object' ? v.attributes : {},
            image: typeof v.image === 'string' ? v.image : v.image?.src || null,
        };
    }).filter((v) => v.externalId);
    return {
        externalId: str(p.id ?? p._id ?? p.sku),
        name: str(p.name || p.title),
        sku: str(p.sku),
        description: stripHtml(p.description || p.shortDescription || ''),
        regularPrice: Math.max(regular, sale),
        salePrice: sale || regular,
        stock: p.stock === undefined || p.stock === null ? null : Math.max(0, parseInt(p.stock) || 0),
        inStock: p.inStock !== false && p.in_stock !== false,
        images: imgs,
        categoryPath: categoryPath.map(str).filter(Boolean),
        published: p.published !== false && p.status !== 'draft',
        variants,
    };
}

function wooAttrs(attrs) {
    const out = {};
    for (const a of attrs || []) if (a?.name && a.option) out[a.name] = a.option;
    return out;
}

function normalizeWooProduct(p, variations, catById) {
    const path = [];
    const first = (p.categories || [])[0];
    let c = first ? catById.get(first.id) || { id: first.id, name: first.name, parent: 0 } : null;
    while (c && path.length < 5) {
        path.unshift(c.name);
        c = c.parent ? catById.get(c.parent) : null;
    }
    const regular = num(p.regular_price || p.price);
    const sale = num(p.sale_price || p.price) || regular;
    return {
        externalId: String(p.id),
        name: str(p.name).replace(/&amp;/g, '&'),
        sku: str(p.sku),
        description: stripHtml(p.description || p.short_description),
        regularPrice: Math.max(regular, sale),
        salePrice: sale,
        stock: p.manage_stock ? Math.max(0, parseInt(p.stock_quantity) || 0) : null,
        inStock: p.stock_status !== 'outofstock',
        images: (p.images || []).map((i) => i.src).filter(Boolean),
        categoryPath: path.map((n) => str(n).replace(/&amp;/g, '&')),
        published: p.status === 'publish',
        variants: (variations || []).map((v) => {
            const vr = num(v.regular_price || v.price);
            const vs = num(v.sale_price || v.price) || vr;
            return {
                externalId: String(v.id),
                sku: str(v.sku),
                regularPrice: Math.max(vr, vs),
                salePrice: vs,
                stock: v.manage_stock ? Math.max(0, parseInt(v.stock_quantity) || 0) : null,
                attributes: wooAttrs(v.attributes),
                image: v.image?.src || null,
            };
        }),
    };
}

// order: { externalId, number, date, status, customer{name,phone,email}, address{address,city,district}, items[], shippingCost, discount, total, paid, paymentMethod, note }
function normalizeWooOrder(o) {
    const b = o.billing || {};
    const s = o.shipping || {};
    const name = str(`${s.first_name || b.first_name || ''} ${s.last_name || b.last_name || ''}`) || 'Customer';
    const addr = [s.address_1 || b.address_1, s.address_2 || b.address_2].map(str).filter(Boolean).join(', ');
    const created = o.date_created_gmt ? `${o.date_created_gmt}Z` : o.date_created;
    return {
        externalId: String(o.id),
        number: str(o.number || o.id),
        date: created ? new Date(created) : new Date(),
        status: o.status,
        customer: { name, phone: str(s.phone || b.phone), email: str(b.email) },
        address: { address: addr, city: str(s.city || b.city), district: str(s.state || b.state) },
        items: (o.line_items || []).map((li) => {
            const qty = Math.max(1, parseInt(li.quantity) || 1);
            return {
                externalProductId: li.product_id ? String(li.product_id) : '',
                externalVariantId: li.variation_id ? String(li.variation_id) : '',
                sku: str(li.sku),
                name: str(li.name),
                quantity: qty,
                // price before cart-level coupons; the coupons are the order discount
                unitPrice: Math.round((num(li.subtotal) / qty) * 100) / 100,
            };
        }),
        shippingCost: num(o.shipping_total),
        discount: num(o.discount_total),
        total: num(o.total),
        paid: Boolean(o.date_paid) && o.payment_method !== 'cod',
        paymentMethod: o.payment_method === 'cod' || !o.payment_method ? 'COD' : 'OnlinePayment',
        note: str(o.customer_note),
    };
}

function normalizeCustomOrder(o) {
    const c = o.customer || {};
    const a = o.address || o.shippingAddress || o.shipping || {};
    const items = (o.items || o.lineItems || o.products || []).map((it) => {
        const qty = Math.max(1, parseInt(it.quantity ?? it.qty) || 1);
        return {
            externalProductId: str(it.productId ?? it.product_id ?? it.id),
            externalVariantId: str(it.variantId ?? it.variant_id ?? it.variationId),
            // WordPress plugin order form: the product picked from this admin's own catalog
            localProductId: parseInt(it.localProductId) || null,
            localVariantId: parseInt(it.localVariantId) || null,
            sku: str(it.sku),
            name: str(it.name || it.title),
            quantity: qty,
            unitPrice: num(it.price ?? it.unitPrice ?? it.unit_price ?? (num(it.total) / qty)),
        };
    });
    const sub = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    const shipping = num(o.shippingCost ?? o.shipping_cost ?? o.deliveryCharge ?? o.delivery_charge);
    const discount = num(o.discount);
    const pm = str(o.paymentMethod || o.payment_method).toLowerCase();
    return {
        externalId: str(o.id ?? o._id ?? o.orderId ?? o.number),
        number: str(o.number ?? o.orderNumber ?? o.id),
        date: o.createdAt || o.date || o.created_at ? new Date(o.createdAt || o.date || o.created_at) : new Date(),
        status: str(o.status),
        customer: { name: str(c.name || c.fullName || o.name) || 'Customer', phone: str(c.phone || c.mobile || o.phone), email: str(c.email || o.email) },
        address: { address: str(a.address || a.address1 || a.line1 || o.address), city: str(a.city || a.area), district: str(a.district || a.state || a.zone) },
        items,
        shippingCost: shipping,
        discount,
        total: o.total !== undefined ? num(o.total) : Math.max(0, sub + shipping - discount),
        paid: o.paid === true || o.isPaid === true,
        paymentMethod: !pm || pm === 'cod' || pm.includes('cash') ? 'COD' : 'OnlinePayment',
        note: str(o.note || o.customerNote),
    };
}

// ---------------------------------------------------------------- readers
async function wooCategories(conn) {
    const get = wooClient(conn);
    const map = new Map();
    for (let page = 1; page <= 50; page++) {
        const { data } = await get('/products/categories', { params: { per_page: PER_PAGE, page } });
        for (const c of data) map.set(c.id, { id: c.id, name: c.name, parent: c.parent, image: c.image?.src || '' });
        if (data.length < PER_PAGE) break;
    }
    return map;
}

/** every product of the site, page by page: onPage(products[]) */
async function eachProduct(conn, onPage) {
    if (conn.platform === 'WOOCOMMERCE') {
        const get = wooClient(conn);
        const cats = await wooCategories(conn);
        for (let page = 1; page <= MAX_PAGES; page++) {
            const { data, headers } = await get('/products', { params: { per_page: PER_PAGE, page, status: 'any' } });
            const list = [];
            for (const p of data) {
                let variations = [];
                if (p.type === 'variable') {
                    for (let vp = 1; vp <= 20; vp++) {
                        const r = await get(`/products/${p.id}/variations`, { params: { per_page: PER_PAGE, page: vp } });
                        variations = variations.concat(r.data);
                        if (r.data.length < PER_PAGE) break;
                    }
                }
                list.push(normalizeWooProduct(p, variations, cats));
            }
            await onPage(list, Number(headers['x-wp-total']) || null);
            if (data.length < PER_PAGE) break;
        }
        return;
    }
    if (!conn.productsUrl) throw new Error('Products URL is empty');
    for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await customGet(conn, conn.productsUrl, { page, limit: PER_PAGE });
        await onPage(data.map(normalizeCustomProduct).filter((p) => p.externalId && p.name), null);
        if (data.length < PER_PAGE) break;
    }
}

/** one WooCommerce product (webhook) */
async function wooProduct(conn, raw) {
    const get = wooClient(conn);
    const cats = await wooCategories(conn);
    let variations = [];
    if (raw.type === 'variable') {
        const r = await get(`/products/${raw.id}/variations`, { params: { per_page: PER_PAGE } });
        variations = r.data;
    }
    return normalizeWooProduct(raw, variations, cats);
}

/** orders made since `since`: onPage(orders[]) */
async function eachOrder(conn, since, onPage) {
    if (conn.platform === 'WOOCOMMERCE') {
        const get = wooClient(conn);
        for (let page = 1; page <= MAX_PAGES; page++) {
            const { data } = await get('/orders', { params: { per_page: PER_PAGE, page, after: since.toISOString(), orderby: 'date', order: 'asc' } });
            await onPage(data.map((o) => ({ ...normalizeWooOrder(o), _raw: o })));
            if (data.length < PER_PAGE) break;
        }
        return;
    }
    if (!conn.ordersUrl) throw new Error('Orders URL is empty');
    for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await customGet(conn, conn.ordersUrl, { since: since.toISOString(), page, limit: PER_PAGE });
        await onPage(data.map(normalizeCustomOrder).filter((o) => o.externalId));
        if (data.length < PER_PAGE) break;
    }
}

async function testConnection(conn) {
    if (conn.platform === 'WOOCOMMERCE') {
        const get = wooClient(conn);
        const r = await get('/products', { params: { per_page: 1 } });
        const o = await get('/orders', { params: { per_page: 1 } });
        return { products: Number(r.headers['x-wp-total']) || r.data.length, orders: Number(o.headers['x-wp-total']) || o.data.length };
    }
    const out = {};
    if (conn.productsUrl) out.products = (await customGet(conn, conn.productsUrl, { page: 1, limit: 5 })).length;
    if (conn.ordersUrl) out.orders = (await customGet(conn, conn.ordersUrl, { since: new Date(Date.now() - 86400000).toISOString(), page: 1, limit: 5 })).length;
    return out;
}

async function setWooOrderStatus(conn, externalId, status, note) {
    const get = wooClient(conn);
    await get(`/orders/${externalId}`, { method: 'PUT', data: { status } });
    if (note) await get(`/orders/${externalId}/notes`, { method: 'POST', data: { note, customer_note: false } }).catch(() => {});
}

module.exports = {
    eachProduct, eachOrder, wooProduct, testConnection, setWooOrderStatus, httpError,
    normalizeWooOrder, normalizeCustomOrder, normalizeCustomProduct, num, str,
};
