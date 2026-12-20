// Live discount campaigns on the storefront.
// A campaign is live when it is switched on, not deleted, its start has come and its end has not passed
// (worked out now, not from the saved status, so a scheduled campaign starts by itself).
// Every public product response gets `campaignInfo` from the best live campaign covering the product:
// highest priority first, then featured, then newest. The storefront prices cards, product page and cart from it.
const prisma = require('../utils/db');

const TTL_MS = 60 * 1000;
let cached = null;
let cachedAt = 0;
let loading = null;

// URL slug ↔ campaign type
const TYPES = {
    FlashDeal: { slug: 'flash-deals', label: 'Flash Deals' },
    DealsToday: { slug: 'deals-today', label: 'Deals Today' },
    SeasonalSale: { slug: 'seasonal-sale', label: 'Seasonal Sale' },
    CategorySale: { slug: 'category-sale', label: 'Category Sale' },
    ClearanceSale: { slug: 'clearance-sale', label: 'Clearance Sale' },
    BulkDiscount: { slug: 'bulk-discount', label: 'Bulk Discount' },
    NewArrival: { slug: 'new-arrival-offers', label: 'New Arrival Offers' },
    BrandPromo: { slug: 'brand-promo', label: 'Brand Promo' },
    SpecialOffer: { slug: 'special-offers', label: 'Special Offers' },
};
const typeOfSlug = (slug) => Object.keys(TYPES).find((k) => TYPES[k].slug === slug) || null;

const liveWhere = (now = new Date()) => ({
    active: true,
    isDeleted: false,
    AND: [
        { OR: [{ startAt: null }, { startAt: { lte: now } }] },
        { OR: [{ endAt: null }, { endAt: { gte: now } }] },
    ],
});

/** what a campaign looks like right now (for the admin list) */
function liveStatus(c, now = new Date()) {
    if (c.isDeleted) return 'Deleted';
    if (!c.active) return 'Paused';
    if (c.startAt && new Date(c.startAt) > now) return 'Scheduled';
    if (c.endAt && new Date(c.endAt) < now) return 'Expired';
    if (c.stockLimit && (c.stockUsed || 0) >= c.stockLimit) return 'Completed';
    return 'Active';
}

async function build() {
    const now = new Date();
    const campaigns = await prisma.discountCampaign.findMany({
        where: liveWhere(now),
        orderBy: [{ priority: 'desc' }, { isFeatured: 'desc' }, { createdAt: 'desc' }],
        include: {
            discountProducts: { select: { productId: true } },
            discountCategories: { select: { categoryId: true } },
            discountSubCategories: { select: { subCategoryId: true } },
        },
    });
    const list = [];
    for (const c of campaigns) {
        if (c.stockLimit && (c.stockUsed || 0) >= c.stockLimit) continue;
        const ids = new Set(c.discountProducts.map((p) => p.productId));
        const catIds = c.discountCategories.map((x) => x.categoryId);
        const subIds = c.discountSubCategories.map((x) => x.subCategoryId);
        if (!c.appliesToAll && (catIds.length || subIds.length)) {
            const rows = await prisma.product.findMany({
                where: { OR: [...(subIds.length ? [{ subCategoryId: { in: subIds } }] : []), ...(catIds.length ? [{ subCategory: { categoryId: { in: catIds } } }] : [])] },
                select: { id: true },
            });
            rows.forEach((r) => ids.add(r.id));
        }
        list.push({
            all: Boolean(c.appliesToAll),
            ids,
            info: {
                id: c.id,
                campaignName: c.name,
                campaignCode: c.campaignCode,
                campaignType: c.campaignType,
                campaignSlug: TYPES[c.campaignType]?.slug || null,
                discountType: c.discountType,
                discountValue: Number(c.discountValue),
                discountPercentage: c.discountType === 'Percentage' ? Number(c.discountValue) : null,
                maxDiscountAmount: c.maxDiscountAmount !== null ? Number(c.maxDiscountAmount) : null,
                minOrderAmount: c.minOrderAmount !== null ? Number(c.minOrderAmount) : null,
                showBadge: c.showBadge,
                badgeText: c.badgeText || null,
                badgeColor: c.badgeColor || null,
                showCountdown: c.showCountdown,
                startAt: c.startAt,
                endAt: c.endAt,
                combinableWithCoupon: c.combinableWithCoupon,
            },
            summary: {
                id: c.id,
                name: c.name,
                description: c.description || null,
                campaignType: c.campaignType,
                slug: TYPES[c.campaignType]?.slug || null,
                label: TYPES[c.campaignType]?.label || c.campaignType,
                bannerImage: c.bannerImage || null,
                discountType: c.discountType,
                discountValue: Number(c.discountValue),
                maxDiscountAmount: c.maxDiscountAmount !== null ? Number(c.maxDiscountAmount) : null,
                showCountdown: c.showCountdown,
                badgeText: c.badgeText || null,
                badgeColor: c.badgeColor || null,
                isFeatured: c.isFeatured,
                appliesToAll: Boolean(c.appliesToAll),
                productCount: c.appliesToAll ? null : ids.size,
                startAt: c.startAt,
                endAt: c.endAt,
            },
        });
    }
    // the earliest time something changes: then the cache must be rebuilt even inside the TTL
    const nextStart = await prisma.discountCampaign.findFirst({
        where: { active: true, isDeleted: false, startAt: { gt: now } },
        orderBy: { startAt: 'asc' },
        select: { startAt: true },
    });
    const ends = list.map((x) => x.info.endAt).filter(Boolean).map((d) => new Date(d).getTime());
    const changeAt = Math.min(...ends, nextStart ? new Date(nextStart.startAt).getTime() : Infinity);
    return { list, byId: new Map(), changeAt, at: now.getTime() };
}

async function index() {
    const now = Date.now();
    if (cached && now - cachedAt < TTL_MS && now < cached.changeAt) return cached;
    if (!loading) {
        loading = build()
            .then((c) => { cached = c; cachedAt = Date.now(); return c; })
            .finally(() => { loading = null; });
    }
    return loading;
}

function invalidate() {
    cached = null;
    cachedAt = 0;
}

function campaignFor(idx, productId) {
    if (idx.byId.has(productId)) return idx.byId.get(productId);
    const hit = idx.list.find((c) => c.all || c.ids.has(productId));
    const info = hit ? hit.info : null;
    idx.byId.set(productId, info);
    return info;
}

// ---------------------------------------------------------------------------
// Prices. Everything the storefront shows and charges is worked out here.
//  regularPrice  the price before any discount
//  sellingPrice  after the product's own discount (regularPrice above price, or its discountType/discountValue)
//  campaign      the live campaign's discount, taken off the selling price (it stacks on the product's own discount)
//  finalPrice    what the customer pays for one
// ---------------------------------------------------------------------------
const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};
const taka = (n) => Math.round(n);

function ownPrice(item, product) {
    const price = num(item.price);
    const reg = num(item.regularPrice);
    if (reg > price) return { regular: reg, selling: price };
    const dv = num(product.discountValue);
    if (dv > 0 && product.discountType) {
        const off = product.discountType === 'Fixed' ? Math.min(dv, price) : (price * dv) / 100;
        return { regular: price, selling: taka(price - off) };
    }
    return { regular: price, selling: price };
}

function campaignOff(info, base) {
    if (!info || !(info.discountValue > 0) || base <= 0) return 0;
    if (info.discountType === 'Fixed') return Math.min(info.discountValue, base);
    let off = (base * info.discountValue) / 100;
    if (info.maxDiscountAmount && off > info.maxDiscountAmount) off = info.maxDiscountAmount;
    return taka(off);
}

/** price of a product (variant = null) or one of its variants, with the live campaign (info) on top */
function priceOf(product, variant, info) {
    const own = ownPrice(variant || product, product);
    const campaignDiscount = campaignOff(info, own.selling);
    const finalPrice = Math.max(0, own.selling - campaignDiscount);
    return {
        regularPrice: own.regular,
        sellingPrice: own.selling,
        campaignDiscount,
        finalPrice,
        discountPercent: own.regular > 0 ? Math.round(((own.regular - finalPrice) / own.regular) * 100) : 0,
    };
}

/** what one unit costs at checkout right now (used by order creation and the checkout quote) */
async function unitPrice(product, variant) {
    const idx = await index();
    const info = campaignFor(idx, product.id);
    return { ...priceOf(product, variant, info), campaign: info ? { id: info.id, name: info.campaignName, minOrderAmount: info.minOrderAmount } : null };
}

// storefront copy: price fields become the final price, so every page shows what checkout will charge
function storePrice(body) {
    const info = body.campaignInfo || null;
    const p = priceOf(body, null, info);
    body.pricing = p;
    body.price = String(p.finalPrice);
    body.regularPrice = p.regularPrice > p.finalPrice ? String(p.regularPrice) : null;
    body.discountType = null;
    body.discountValue = 0;
    if (Array.isArray(body.productVariants)) {
        for (const v of body.productVariants) {
            if (!v || typeof v !== 'object') continue;
            const vp = priceOf(body, v, info);
            v.pricing = vp;
            v.price = String(vp.finalPrice);
            v.regularPrice = vp.regularPrice > vp.finalPrice ? String(vp.regularPrice) : null;
        }
    }
    if (info) {
        // the discount is already inside price: keep what to show, never apply it again
        body.campaignInfo = {
            ...info,
            offType: info.discountType,
            offValue: info.discountValue,
            discountValue: 0,
            badgeLabel: info.badgeText || (info.discountType === 'Fixed' ? `৳${info.discountValue} OFF` : `${info.discountValue}% OFF`),
            applied: true,
        };
    }
}

const looksLikeProduct = (o) => typeof o.id === 'number' && typeof o.productName === 'string' && ('price' in o || 'slug' in o);

/** add campaignInfo to every product object in a response body */
function attach(body, idx, depth = 0, store = false) {
    if (!body || depth > 7 || (!store && !idx.list.length)) return body;
    if (Array.isArray(body)) {
        for (const x of body) attach(x, idx, depth + 1, store);
        return body;
    }
    if (typeof body !== 'object' || body instanceof Date) return body;
    if (looksLikeProduct(body) && body.campaignInfo === undefined && body.pricing === undefined) {
        const info = campaignFor(idx, body.id);
        if (info) {
            body.campaignInfo = info;
            body.hasCampaignDiscount = true;
        }
        if (store && 'price' in body) storePrice(body);
    }
    for (const k of Object.keys(body)) {
        const v = body[k];
        if (v && typeof v === 'object') attach(v, idx, depth + 1, store);
    }
    return body;
}

/** Express middleware for public GET product routes */
function withCampaigns(req, res, next) {
    if (req.method !== 'GET') return next();
    const send = res.json.bind(res);
    // the storefront asks for final prices; the admin panel always gets the product's own fields
    const store = String(req.get('X-Glow-App') || '').toLowerCase() === 'store';
    if (store) res.set('Vary', 'X-Glow-App');
    res.json = (body) => {
        if (res.statusCode >= 400) return send(body);
        index()
            .then((idx) => { try { attach(body, idx, 0, store); } catch (e) { console.error('[campaigns] attach:', e.message); } send(body); })
            .catch((e) => { console.error('[campaigns] load:', e.message); send(body); });
        return res;
    };
    next();
}

/** live campaigns for the storefront (footer links, deals pages) */
async function liveCampaigns() {
    const idx = await index();
    return idx.list.map((x) => x.summary).filter((s) => s.appliesToAll || s.productCount > 0);
}

module.exports = { TYPES, typeOfSlug, liveWhere, liveStatus, withCampaigns, liveCampaigns, invalidate, index, attach, priceOf, unitPrice };
