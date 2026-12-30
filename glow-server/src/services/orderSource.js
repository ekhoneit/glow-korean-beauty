// Where an order came from (OnlineOrder.orderSource).
// Website orders: the storefront remembers the last ad click (fbclid / gclid / ttclid / utm_source) for 7 days
// and sends it as metaTracking.origin; no ad click = ORGANIC. Orders made in the admin carry the source the
// staff member picked (phone call, Messenger ...). A checkout recovered by follow-up = INCOMPLETE.

const SOURCES = ['META', 'GOOGLE', 'TIKTOK', 'ORGANIC', 'INCOMPLETE', 'PHONE_CALL', 'TELESALES', 'MESSENGER', 'WHATSAPP', 'WEBSITE', 'POS', 'OTHERS'];
const LABEL = {
    META: 'Meta',
    GOOGLE: 'Google',
    TIKTOK: 'TikTok',
    ORGANIC: 'Organic',
    INCOMPLETE: 'Incomplete',
    PHONE_CALL: 'Phone call',
    TELESALES: 'Telesales',
    MESSENGER: 'Messenger',
    WHATSAPP: 'WhatsApp',
    WEBSITE: 'Connected website',
    POS: 'POS (shop sale)',
    OTHERS: 'Others',
    UNKNOWN: 'Not recorded',
};
// sources that come from paid ads
const PAID = new Set(['META', 'GOOGLE', 'TIKTOK']);

const clean = (v) => {
    const s = String(v || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    return SOURCES.includes(s) ? s : null;
};

/** source for a new order from the request body (admin pick first, then the storefront's ad click) */
function fromOrderBody(body = {}) {
    const picked = clean(body.orderSource);
    if (picked) return picked;
    const origin = body.metaTracking?.origin || body.origin;
    const fromSite = clean(origin?.source);
    if (fromSite) return fromSite;
    // older storefront builds: the Meta click cookie still tells an ad click apart
    if (body.metaTracking?.fbc) return 'META';
    return body.metaTracking ? 'ORGANIC' : null;
}

const labelOf = (s) => LABEL[s || 'UNKNOWN'] || s;

module.exports = { SOURCES, LABEL, PAID, clean, fromOrderBody, labelOf };
