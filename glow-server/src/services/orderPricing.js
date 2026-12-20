// Storefront order prices: every item's price is worked out here from the product and the live campaign,
// never taken from the browser. Admin / POS orders and landing-page orders keep the prices they send.
const jwt = require('jsonwebtoken');
const prisma = require('../utils/db');
const { unitPrice } = require('./campaignPricing');

const JWT_SECRET = process.env.JWT_SECRET || process.env.BETTER_AUTH_SECRET || 'glowbeauty-jwt-secret-key';
const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};

/** true when the request carries the token of an admin-panel user */
async function isAdminRequest(req) {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return false;
    try {
        const decoded = jwt.verify(h.slice(7), JWT_SECRET);
        if (!decoded?.id) return false;
        const a = await prisma.adminUser.findFirst({ where: { authId: decoded.id }, select: { id: true } });
        return Boolean(a);
    } catch {
        return false;
    }
}

/**
 * items: validated order items, each with _product (and variant for variant items).
 * Sets unitPrice / lineTotal / discount on each item from the server price.
 * Returns how much the order changes: { lineDelta, regularDelta } (server minus what the browser sent).
 */
async function priceStoreItems(items) {
    const quotes = [];
    for (const it of items) quotes.push(await unitPrice(it._product, it.isVariant ? it.variant : null));

    // a campaign with a minimum order applies only when the order (before campaigns) reaches it
    const before = items.reduce((s, it, i) => s + quotes[i].sellingPrice * Math.max(1, parseInt(it.quantity || 1)), 0);

    let lineDelta = 0;
    let regularDelta = 0;
    items.forEach((it, i) => {
        const q = quotes[i];
        const qty = Math.max(1, parseInt(it.quantity || 1));
        let price = q.campaign?.minOrderAmount && before < q.campaign.minOrderAmount ? q.sellingPrice : q.finalPrice;

        // order bump: another item in the cart offers this product as its add-on at a lower price
        const main = items.find((o) => o !== it && o._product?.orderBumpProductId === it.productId);
        if (main && qty === 1) {
            const base = main._product.orderBumpPrice != null ? num(main._product.orderBumpPrice) : price;
            price = Math.max(0, base - num(main._product.orderBumpDiscount));
        }

        const oldUnit = num(it.unitPrice ?? it.price ?? it.actualPrice);
        const oldLine = it.lineTotal != null ? num(it.lineTotal) : oldUnit * qty;
        const oldRegular = num(it.originalPrice || oldUnit) * qty;
        it.unitPrice = price;
        it.lineTotal = price * qty;
        it.discount = Math.max(0, q.regularPrice - price) * qty;
        lineDelta += it.lineTotal - oldLine;
        regularDelta += q.regularPrice * qty - oldRegular;
    });
    return { lineDelta: Math.round(lineDelta), regularDelta: Math.round(regularDelta) };
}

/**
 * Checkout quote: what each cart line costs now, the same way the order will be priced.
 * raw: [{ productId, productVariantId?, quantity }]
 */
async function quote(raw) {
    const list = (Array.isArray(raw) ? raw : []).slice(0, 100);
    const ids = [...new Set(list.map((r) => parseInt(r.productId)).filter(Boolean))];
    const products = await prisma.product.findMany({ where: { id: { in: ids } }, include: { productVariants: true } });
    const byId = new Map(products.map((p) => [p.id, p]));
    const items = [];
    for (const r of list) {
        const p = byId.get(parseInt(r.productId));
        if (!p) continue;
        const vid = r.productVariantId ? parseInt(r.productVariantId) : null;
        const variant = vid ? p.productVariants.find((v) => v.id === vid) : null;
        if (vid && !variant) continue;
        items.push({ productId: p.id, productVariantId: vid, quantity: Math.max(1, parseInt(r.quantity || 1)), _product: p, variant, isVariant: Boolean(variant) });
    }
    await priceStoreItems(items);
    return items.map((it) => ({
        productId: it.productId,
        productVariantId: it.productVariantId,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        regularPrice: Math.round(it.unitPrice + it.discount / it.quantity),
    }));
}

module.exports = { isAdminRequest, priceStoreItems, quote };
