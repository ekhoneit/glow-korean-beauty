// Short memory cache for the storefront's public GET requests (catalog and site content).
//
// - Only GET requests without an Authorization header (admin and logged-in customers always get fresh data).
// - Kept TTL_MS; any write to the API (admin save, new order, stock change) clears it at once,
//   so a change shows on the site with the next request.
// - The key includes the X-Glow-App header, because storefront prices carry campaign discounts.
// - One server container: memory is faster than Redis here. Redis is only needed when the API runs
//   as several instances that must share one cache.
const TTL_MS = 60 * 1000;
const MAX_ENTRIES = 1500;
const MAX_BYTES = 2 * 1024 * 1024; // a single answer larger than this is not kept

const PREFIXES = [
    '/api/main-categories', '/api/categories', '/api/sub-categories', '/api/brands', '/api/collections',
    '/api/product', '/api/discount-campaign', '/api/hero', '/api/hero-sliders', '/api/blog', '/api/our-store',
    '/api/policies', '/api/faqs', '/api/promos', '/api/top-picks', '/api/about-us', '/api/mission-vision',
    '/api/team-member', '/api/member-status', '/api/our-client', '/api/client-status', '/api/bento-gallery',
    '/api/mid-banner', '/api/testimonials', '/api/popup-banner', '/api/store-settings', '/api/contact',
];
const matches = (url) => PREFIXES.some((p) => url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}?`));

const store = new Map();
let hits = 0;
let misses = 0;

function clear() {
    store.clear();
}

function publicCache(req, res, next) {
    // any write anywhere: drop everything (cheap, and never stale)
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
        clear();
        return next();
    }
    if (req.method !== 'GET' || req.headers.authorization || !matches(req.originalUrl)) return next();

    const key = `${req.headers['x-glow-app'] || ''}|${req.originalUrl}`;
    const hit = store.get(key);
    if (hit && hit.until > Date.now()) {
        hits += 1;
        res.set('X-Cache', 'HIT');
        res.status(hit.status).type('application/json').send(hit.body);
        return undefined;
    }
    misses += 1;
    const json = res.json.bind(res);
    res.json = (body) => {
        try {
            if (res.statusCode === 200) {
                const text = JSON.stringify(body);
                if (text.length <= MAX_BYTES) {
                    if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value);
                    store.set(key, { until: Date.now() + TTL_MS, status: 200, body: text });
                }
            }
        } catch (_) { /* not cacheable */ }
        res.set('X-Cache', 'MISS');
        return json(body);
    };
    return next();
}

const stats = () => ({ entries: store.size, hits, misses });

module.exports = { publicCache, clear, stats };
