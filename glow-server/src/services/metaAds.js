/**
 * Meta Ads (Ads Manager data) through the Marketing API, read only.
 *
 * - Connection: Ad Account ID + an access token with the ads_read permission, saved from the admin
 *   panel (Analytics -> Pixel, GTM & GA -> Meta Ads Manager). The token is stored encrypted in the
 *   CourierSettings table under the row "meta_ads" (the table that keeps integration secrets).
 * - Nothing is copied into our database: every report is read live from Meta for the chosen dates,
 *   so any past period Meta still keeps (about 37 months) can be opened. Answers are cached briefly
 *   to stay inside Meta's rate limits.
 * - Money is reported in the ad account's own currency (usually USD); the admin converts to taka.
 */
const crypto = require('crypto');
const axios = require('axios');
const prisma = require('../utils/db');

const ROW = 'meta_ads';
const DEFAULT_API_VERSION = 'v24.0';
const SETTINGS_CACHE_MS = 60 * 1000;
const MAX_PAGES = 40; // 40 pages x 500 rows: far beyond any real account, stops a runaway loop

const httpError = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());
const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};
const round = (n, d = 2) => {
    const f = 10 ** d;
    return Math.round((Number(n) || 0) * f) / f;
};

// ---------------------------------------------------------------- encryption
function key() {
    const secret = ['FRAUD_CHECK_SECRET', 'JWT_SECRET', 'BETTER_AUTH_SECRET'].map((k) => clean(process.env[k])).find(Boolean);
    if (!secret) throw httpError('Server secret is missing (JWT_SECRET)', 500);
    return crypto.createHash('sha256').update(`meta-ads:${secret}`).digest();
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
let settingsCache = null;

const normAccount = (v) => clean(v).replace(/^act_/i, '').replace(/\D/g, '');

async function read(force = false) {
    if (!force && settingsCache && Date.now() - settingsCache.at < SETTINGS_CACHE_MS) return settingsCache;
    const row = await prisma.courierSetting.findUnique({ where: { courier: ROW } }).catch(() => null);
    let secrets = {};
    if (row?.secrets) {
        try { secrets = decrypt(row.secrets); } catch (e) { console.error('[meta-ads] saved token cannot be read:', e.message); }
    }
    const values = {
        adAccountId: normAccount(row?.config?.adAccountId),
        accessToken: clean(secrets.accessToken),
        apiVersion: /^v\d+\.\d+$/.test(clean(row?.config?.apiVersion)) ? clean(row.config.apiVersion) : DEFAULT_API_VERSION,
        accountName: clean(row?.config?.accountName),
        currency: clean(row?.config?.currency),
    };
    settingsCache = { at: Date.now(), row, values };
    return settingsCache;
}

const NOT_CONNECTED = 'Meta Ads is not connected. Add the Ad Account ID and access token in Analytics → Pixel, GTM & GA → Meta Ads Manager.';

async function connection() {
    const { values } = await read();
    if (!values.accessToken || !values.adAccountId) throw httpError(NOT_CONNECTED, 400, { notConnected: true });
    return values;
}

const mask = (v) => (v ? `••••${v.slice(-6)}` : '');

async function view() {
    const c = await read(true);
    return {
        connected: Boolean(c.values.accessToken && c.values.adAccountId),
        adAccountId: c.values.adAccountId,
        accountName: c.values.accountName,
        currency: c.values.currency,
        tokenSet: Boolean(c.values.accessToken),
        tokenMasked: mask(c.values.accessToken),
        apiVersion: c.values.apiVersion,
        lastStatus: c.row?.lastStatus || null,
        lastError: c.row?.lastError || null,
        lastTestedAt: c.row?.lastTestedAt || null,
    };
}

/** Save from the admin screen, then prove it works by reading the ad account. An empty token keeps the saved one. */
async function save(body = {}) {
    const current = await read(true);
    const accessToken = clean(body.accessToken).replace(/\s+/g, '') || current.values.accessToken;
    const adAccountId = normAccount(body.adAccountId) || current.values.adAccountId;
    const apiVersion = clean(body.apiVersion) || current.values.apiVersion || DEFAULT_API_VERSION;

    if (!adAccountId) throw httpError('Enter the Ad Account ID (the number after act= in the Ads Manager address bar)');
    if (!/^\d{5,25}$/.test(adAccountId)) throw httpError('The Ad Account ID is a number, for example 1234567890123456');
    if (!accessToken) throw httpError('Paste the access token (it needs the ads_read permission)');
    if (!/^[A-Za-z0-9_\-|]{30,}$/.test(accessToken)) throw httpError('This does not look like an access token. Copy it again from Business Settings → System users → Generate new token.');
    if (!/^v\d+\.\d+$/.test(apiVersion)) throw httpError('Graph API version looks like v24.0');

    // check before saving so a wrong token is never stored as "connected"
    const account = await fetchAccount({ accessToken, adAccountId, apiVersion });

    const data = {
        enabled: true,
        config: { adAccountId, apiVersion, accountName: account.name || '', currency: account.currency || '' },
        secrets: encrypt({ accessToken }),
        lastStatus: 'ok',
        lastError: null,
        lastTestedAt: new Date(),
    };
    await prisma.courierSetting.upsert({ where: { courier: ROW }, update: data, create: { courier: ROW, ...data } });
    settingsCache = null;
    reportCache.clear();
    return { settings: await view(), account };
}

async function remove() {
    await prisma.courierSetting.deleteMany({ where: { courier: ROW } });
    settingsCache = null;
    reportCache.clear();
}

async function revealToken() {
    return (await read(true)).values.accessToken;
}

async function recordStatus(ok, error) {
    await prisma.courierSetting.update({
        where: { courier: ROW },
        data: { lastStatus: ok ? 'ok' : 'error', lastError: ok ? null : String(error || '').slice(0, 500), lastTestedAt: new Date() },
    }).catch(() => {});
    settingsCache = null;
}

// ---------------------------------------------------------------- Graph API
/** Meta's error turned into a sentence the admin can act on */
function explain(err) {
    const e = err?.response?.data?.error;
    if (!e) {
        if (err?.code === 'ECONNABORTED') return httpError('Meta took too long to answer. Try again in a minute.', 504);
        return httpError(err?.message || 'Could not reach Meta', 502);
    }
    const code = Number(e.code);
    let message = e.error_user_msg || e.message || 'Meta refused the request';
    if (code === 190) message = 'The access token is wrong or has expired. Generate a new token and save it again.';
    else if (code === 200 || code === 10 || code === 294) message = 'This token cannot read this ad account. Give the system user access to the ad account and include the ads_read permission when generating the token.';
    else if (code === 100 && /act_|ad account|nonexisting|does not exist/i.test(e.message || '')) message = 'Meta cannot find this Ad Account ID, or this token has no access to it. Check the number after act= in Ads Manager.';
    else if ([4, 17, 32, 613, 80000, 80004].includes(code)) message = 'Meta is limiting requests for this ad account right now. Wait a few minutes and refresh.';
    return httpError(message, code === 190 ? 401 : 400, { metaCode: code });
}

async function graphGet(conn, path, params = {}) {
    try {
        const res = await axios.get(`https://graph.facebook.com/${conn.apiVersion}/${path}`, {
            params: { ...params, access_token: conn.accessToken },
            timeout: 30000,
        });
        return res.data;
    } catch (err) {
        throw explain(err);
    }
}

// Meta answers "Please reduce the amount of data you're asking for" when one page is too heavy
const TOO_MUCH = /reduce the amount of data/i;

/** every page of a list edge; a page Meta finds too heavy is asked again with half the rows */
async function graphAll(conn, path, params = {}) {
    const limit = Number(params.limit) || 500;
    const out = [];
    try {
        let page = await graphGet(conn, path, { ...params, limit });
        for (let i = 0; i < MAX_PAGES; i++) {
            out.push(...(page?.data || []));
            const next = page?.paging?.next;
            if (!next) break;
            try {
                page = (await axios.get(next, { timeout: 30000 })).data;
            } catch (err) {
                throw explain(err);
            }
        }
    } catch (err) {
        if (TOO_MUCH.test(err?.message || '') && limit > 25) return graphAll(conn, path, { ...params, limit: Math.floor(limit / 2) });
        throw err;
    }
    return out;
}

/** rows of a list edge picked by id, 50 ids per request (the ?ids= shortcut is gone since v26) */
async function graphByIds(conn, edge, ids, fields, extra = {}) {
    const out = [];
    for (let i = 0; i < ids.length; i += 50) {
        const filtering = JSON.stringify([{ field: 'id', operator: 'IN', value: ids.slice(i, i + 50) }]);
        out.push(...(await graphAll(conn, edge, { fields, filtering, limit: 50, ...extra })));
    }
    return out;
}

const ACCOUNT_STATUS = { 1: 'Active', 2: 'Disabled', 3: 'Unsettled (payment due)', 7: 'Pending risk review', 8: 'Pending settlement', 9: 'In grace period', 100: 'Pending closure', 101: 'Closed', 201: 'Any active', 202: 'Any closed' };

async function fetchAccount(conn) {
    const a = await graphGet(conn, `act_${conn.adAccountId}`, {
        fields: 'name,account_id,currency,account_status,disable_reason,amount_spent,balance,spend_cap,timezone_name,business_name,created_time',
    });
    // amount_spent / balance / spend_cap come in the currency's smallest unit (cents for USD)
    const minor = (v) => (v === undefined || v === null || v === '' ? null : num(v) / 100);
    return {
        id: a.account_id,
        name: a.name,
        businessName: a.business_name || null,
        currency: a.currency,
        timezone: a.timezone_name,
        status: ACCOUNT_STATUS[a.account_status] || String(a.account_status ?? ''),
        statusCode: a.account_status,
        lifetimeSpent: minor(a.amount_spent),
        balanceDue: minor(a.balance),
        spendCap: minor(a.spend_cap) || null,
        createdAt: a.created_time || null,
    };
}

// ---------------------------------------------------------------- report cache
const reportCache = new Map(); // key -> { at, ttl, value }
async function cached(cacheKey, ttl, fn) {
    const hit = reportCache.get(cacheKey);
    if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
    const value = await fn();
    reportCache.set(cacheKey, { at: Date.now(), ttl, value });
    if (reportCache.size > 300) reportCache.delete(reportCache.keys().next().value);
    return value;
}

// ---------------------------------------------------------------- dates
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toDate = (s) => new Date(`${s}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const bdToday = () => fmt(new Date(Date.now() + 6 * 3600000));

/** { since, until, days, lifetime } — empty start means the whole history Meta keeps */
function resolveRange(start, end) {
    const today = bdToday();
    let until = ISO.test(clean(end)) ? clean(end) : today;
    if (until > today) until = today;
    const lifetime = !ISO.test(clean(start));
    // Meta keeps insights for 37 months
    const oldest = fmt(addDays(toDate(today), -(37 * 30)));
    let since = lifetime ? oldest : clean(start);
    if (since < oldest) since = oldest;
    if (since > until) throw httpError('The start date is after the end date');
    const days = Math.round((toDate(until) - toDate(since)) / 86400000) + 1;
    return { since, until, days, lifetime };
}

const previousOf = (r) => {
    const until = fmt(addDays(toDate(r.since), -1));
    const since = fmt(addDays(toDate(until), -(r.days - 1)));
    return { since, until, days: r.days };
};

// ---------------------------------------------------------------- metrics
const INSIGHT_FIELDS = [
    'spend', 'impressions', 'reach', 'frequency', 'clicks', 'inline_link_clicks', 'cpm',
    'actions', 'action_values', 'cost_per_action_type',
].join(',');

/** first action type found, in order of preference (Meta reports the same purchase under several names) */
function pick(list, types) {
    if (!Array.isArray(list)) return 0;
    for (const t of types) {
        const hit = list.find((a) => a.action_type === t);
        if (hit) return num(hit.value);
    }
    return 0;
}
const A = {
    purchase: ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase'],
    addToCart: ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'],
    checkout: ['omni_initiated_checkout', 'initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'],
    viewContent: ['omni_view_content', 'view_content', 'offsite_conversion.fb_pixel_view_content'],
    messages: ['onsite_conversion.messaging_conversation_started_7d'],
    leads: ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'],
    landingViews: ['landing_page_view', 'omni_landing_page_view'],
    videoViews: ['video_view'],
    engagement: ['post_engagement', 'page_engagement'],
};

function metricsOf(row = {}) {
    const spend = num(row.spend);
    const impressions = num(row.impressions);
    const reach = num(row.reach);
    const linkClicks = num(row.inline_link_clicks);
    const purchases = pick(row.actions, A.purchase);
    const purchaseValue = pick(row.action_values, A.purchase);
    const messages = pick(row.actions, A.messages);
    const leads = pick(row.actions, A.leads);
    return {
        spend: round(spend),
        impressions,
        reach,
        frequency: reach ? round(impressions / reach) : 0,
        clicks: num(row.clicks),
        linkClicks,
        ctr: impressions ? round((linkClicks / impressions) * 100) : 0,
        cpc: linkClicks ? round(spend / linkClicks) : 0,
        cpm: impressions ? round((spend / impressions) * 1000) : 0,
        purchases,
        purchaseValue: round(purchaseValue),
        roas: spend ? round(purchaseValue / spend) : 0,
        costPerPurchase: purchases ? round(spend / purchases) : 0,
        messages,
        costPerMessage: messages ? round(spend / messages) : 0,
        leads,
        costPerLead: leads ? round(spend / leads) : 0,
        addToCart: pick(row.actions, A.addToCart),
        checkouts: pick(row.actions, A.checkout),
        viewContent: pick(row.actions, A.viewContent),
        landingViews: pick(row.actions, A.landingViews),
        videoViews: pick(row.actions, A.videoViews),
        engagement: pick(row.actions, A.engagement),
    };
}

const SUM_KEYS = ['spend', 'impressions', 'clicks', 'linkClicks', 'purchases', 'purchaseValue', 'messages', 'leads', 'addToCart', 'checkouts', 'viewContent', 'landingViews', 'videoViews', 'engagement'];
/** recompute the ratios after adding rows together */
function finish(m) {
    const out = { ...m };
    out.spend = round(out.spend);
    out.purchaseValue = round(out.purchaseValue);
    out.frequency = out.reach ? round(out.impressions / out.reach) : 0;
    out.ctr = out.impressions ? round((out.linkClicks / out.impressions) * 100) : 0;
    out.cpc = out.linkClicks ? round(out.spend / out.linkClicks) : 0;
    out.cpm = out.impressions ? round((out.spend / out.impressions) * 1000) : 0;
    out.roas = out.spend ? round(out.purchaseValue / out.spend) : 0;
    out.costPerPurchase = out.purchases ? round(out.spend / out.purchases) : 0;
    out.costPerMessage = out.messages ? round(out.spend / out.messages) : 0;
    out.costPerLead = out.leads ? round(out.spend / out.leads) : 0;
    return out;
}
const emptyMetrics = () => finish(Object.fromEntries([...SUM_KEYS, 'reach'].map((k) => [k, 0])));

/** the main result an ad was built for, so "cost per result" means something per row */
function resultOf(m, objective = '') {
    const o = String(objective).toUpperCase();
    if (m.purchases || /SALES|CONVERSIONS|PRODUCT_CATALOG/.test(o)) return { type: 'Purchases', count: m.purchases, cost: m.costPerPurchase };
    if (m.messages || /MESSAGES/.test(o)) return { type: 'Messages', count: m.messages, cost: m.costPerMessage };
    if (m.leads || /LEAD/.test(o)) return { type: 'Leads', count: m.leads, cost: m.costPerLead };
    if (/TRAFFIC|LINK_CLICKS/.test(o)) return { type: 'Link clicks', count: m.linkClicks, cost: m.cpc };
    if (/VIDEO/.test(o)) return { type: 'Video views', count: m.videoViews, cost: m.videoViews ? round(m.spend / m.videoViews) : 0 };
    if (/AWARENESS|REACH|BRAND/.test(o)) return { type: 'Reach', count: m.reach, cost: m.reach ? round((m.spend / m.reach) * 1000) : 0, per: 1000 };
    if (/ENGAGEMENT|POST_ENGAGEMENT|PAGE_LIKES/.test(o)) return { type: 'Engagement', count: m.engagement, cost: m.engagement ? round(m.spend / m.engagement) : 0 };
    return { type: 'Link clicks', count: m.linkClicks, cost: m.cpc };
}

// ---------------------------------------------------------------- status
/** Meta's delivery status as one simple group: active / paused / issue / review / ended */
function statusGroup(effective, stopTime) {
    const s = String(effective || '').toUpperCase();
    if (s === 'ACTIVE') {
        if (stopTime && new Date(stopTime).getTime() < Date.now()) return 'ended';
        return 'active';
    }
    if (['PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED'].includes(s)) return 'paused';
    if (['DISAPPROVED', 'WITH_ISSUES', 'PENDING_BILLING_INFO'].includes(s)) return 'issue';
    if (['PENDING_REVIEW', 'IN_PROCESS', 'PREAPPROVED'].includes(s)) return 'review';
    if (['ARCHIVED', 'DELETED'].includes(s)) return 'ended';
    return s ? 'other' : 'ended';
}

const budgetOf = (o, divisor = 100) => ({
    dailyBudget: o?.daily_budget ? num(o.daily_budget) / divisor : null,
    lifetimeBudget: o?.lifetime_budget ? num(o.lifetime_budget) / divisor : null,
});

const OBJECTIVE_LABEL = {
    OUTCOME_SALES: 'Sales', OUTCOME_LEADS: 'Leads', OUTCOME_ENGAGEMENT: 'Engagement', OUTCOME_TRAFFIC: 'Traffic',
    OUTCOME_AWARENESS: 'Awareness', OUTCOME_APP_PROMOTION: 'App promotion', CONVERSIONS: 'Conversions',
    MESSAGES: 'Messages', LINK_CLICKS: 'Traffic', POST_ENGAGEMENT: 'Engagement', REACH: 'Reach',
    BRAND_AWARENESS: 'Awareness', VIDEO_VIEWS: 'Video views', LEAD_GENERATION: 'Leads', PAGE_LIKES: 'Page likes',
    PRODUCT_CATALOG_SALES: 'Catalog sales', APP_INSTALLS: 'App installs', STORE_VISITS: 'Store visits',
};
const objectiveLabel = (o) => OBJECTIVE_LABEL[o] || (o ? String(o).replace(/^OUTCOME_/, '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—');

// ---------------------------------------------------------------- reports
// Lists skip archived objects unless asked; deleted ones stay out (their spend still shows through insights)
const LIST_STATUSES = JSON.stringify(['ACTIVE', 'PAUSED', 'PENDING_REVIEW', 'DISAPPROVED', 'PREAPPROVED', 'PENDING_BILLING_INFO', 'CAMPAIGN_PAUSED', 'ARCHIVED', 'ADSET_PAUSED', 'IN_PROCESS', 'WITH_ISSUES']);

const timeRange = (r) => JSON.stringify({ since: r.since, until: r.until });

async function insights(conn, level, range, extra = {}) {
    const fields = level === 'account'
        ? INSIGHT_FIELDS
        : `${level}_id,${level}_name,${level !== 'campaign' ? 'campaign_id,campaign_name,' : ''}${level === 'ad' ? 'adset_id,adset_name,' : ''}${INSIGHT_FIELDS}`;
    return graphAll(conn, `act_${conn.adAccountId}/insights`, {
        level,
        fields,
        time_range: timeRange(range),
        ...extra,
    });
}

/** ttl: a past period does not change, today's numbers do */
const ttlFor = (range) => (range.until >= bdToday() ? 5 * 60 * 1000 : 60 * 60 * 1000);

/**
 * Dashboard: account, totals (and the previous period of the same length), day by day,
 * campaigns with their status and numbers, and a count of ads by status.
 */
async function overview({ start, end } = {}) {
    const conn = await connection();
    const range = resolveRange(start, end);
    const prev = range.lifetime ? null : previousOf(range);
    const ck = `ov|${conn.adAccountId}|${range.since}|${range.until}`;
    try {
        const result = await cached(ck, ttlFor(range), async () => {
            const [account, totalRows, prevRows, dailyRows, campaignRows, campaigns, ads] = await Promise.all([
                fetchAccount(conn),
                insights(conn, 'account', range),
                prev ? insights(conn, 'account', prev) : Promise.resolve([]),
                // long periods by month: a day-by-day answer for years is too heavy for Meta
                insights(conn, 'account', range, { time_increment: range.days > 400 ? 'monthly' : 1 }),
                insights(conn, 'campaign', range),
                graphAll(conn, `act_${conn.adAccountId}/campaigns`, {
                    fields: 'id,name,objective,status,effective_status,daily_budget,lifetime_budget,start_time,stop_time,created_time,buying_type',
                    effective_status: LIST_STATUSES,
                }),
                graphAll(conn, `act_${conn.adAccountId}/ads`, { fields: 'id,effective_status,campaign_id', effective_status: LIST_STATUSES }),
            ]);

            const totals = totalRows[0] ? metricsOf(totalRows[0]) : emptyMetrics();
            const previous = prev ? (prevRows[0] ? metricsOf(prevRows[0]) : emptyMetrics()) : null;

            // one point per calendar day (zero-filled), or per month for long periods
            const granularity = range.days > 400 ? 'month' : 'day';
            const point = (date, m) => ({ date, spend: m.spend, purchases: m.purchases, purchaseValue: m.purchaseValue, messages: m.messages, linkClicks: m.linkClicks, impressions: m.impressions });
            const daily = [];
            if (granularity === 'month') {
                const sorted = [...dailyRows].sort((a, b) => a.date_start.localeCompare(b.date_start));
                // skip the empty months before the first spend
                const firstSpend = sorted.findIndex((r) => num(r.spend) > 0);
                for (const r of sorted.slice(Math.max(0, firstSpend))) daily.push(point(r.date_start, metricsOf(r)));
            } else {
                const byDay = new Map(dailyRows.map((r) => [r.date_start, metricsOf(r)]));
                const firstDay = range.lifetime && dailyRows.length ? dailyRows.map((r) => r.date_start).sort()[0] : range.since;
                for (let d = toDate(firstDay); fmt(d) <= range.until; d = addDays(d, 1)) daily.push(point(fmt(d), byDay.get(fmt(d)) || emptyMetrics()));
            }

            // ads per status (whole account, right now)
            const adStatus = { active: 0, paused: 0, issue: 0, review: 0, ended: 0, other: 0 };
            const adsPerCampaign = new Map();
            for (const a of ads) {
                adStatus[statusGroup(a.effective_status)] += 1;
                const k = a.campaign_id;
                const c = adsPerCampaign.get(k) || { total: 0, active: 0 };
                c.total += 1;
                if (statusGroup(a.effective_status) === 'active') c.active += 1;
                adsPerCampaign.set(k, c);
            }

            // campaigns: everything that spent in the period, plus whatever is running now
            const meta = new Map(campaigns.map((c) => [c.id, c]));
            const rows = new Map();
            for (const r of campaignRows) rows.set(r.campaign_id, { id: r.campaign_id, name: r.campaign_name, m: metricsOf(r) });
            for (const c of campaigns) {
                if (!rows.has(c.id) && statusGroup(c.effective_status, c.stop_time) === 'active') rows.set(c.id, { id: c.id, name: c.name, m: emptyMetrics() });
            }
            const campaignList = [...rows.values()].map(({ id, name, m }) => {
                const c = meta.get(id);
                const group = c ? statusGroup(c.effective_status, c.stop_time) : 'ended';
                return {
                    id,
                    name: c?.name || name,
                    objective: objectiveLabel(c?.objective),
                    status: c?.effective_status || 'DELETED',
                    statusGroup: group,
                    ...budgetOf(c),
                    startTime: c?.start_time || c?.created_time || null,
                    stopTime: c?.stop_time || null,
                    ads: adsPerCampaign.get(id) || { total: 0, active: 0 },
                    result: resultOf(m, c?.objective),
                    ...m,
                };
            }).sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name));

            // If Meta leaves some spend out of the campaign rows (e.g. deleted campaigns), show it as one row
            // so the table always adds up to the account total, exactly like Ads Manager.
            const listed = campaignList.reduce((a, c) => a + c.spend, 0);
            const gap = round(totals.spend - listed);
            if (gap >= 0.01) {
                const g = finish({ ...emptyMetrics(), spend: gap });
                campaignList.push({
                    id: 'other', name: 'Other (deleted / not listed)', objective: '—', status: 'DELETED', statusGroup: 'ended',
                    dailyBudget: null, lifetimeBudget: null, startTime: null, stopTime: null, ads: { total: 0, active: 0 },
                    result: { type: '—', count: 0, cost: 0 }, ...g, unlisted: true,
                });
            }

            const campaignStatus = { active: 0, paused: 0, issue: 0, review: 0, ended: 0, other: 0 };
            for (const c of campaigns) campaignStatus[statusGroup(c.effective_status, c.stop_time)] += 1;

            return {
                account,
                range,
                previousRange: prev,
                totals: finish(totals),
                previous: previous && finish(previous),
                daily,
                granularity,
                campaigns: campaignList,
                counts: { campaigns: campaignStatus, ads: adStatus, campaignsTotal: campaigns.length, adsTotal: ads.length },
                fetchedAt: new Date().toISOString(),
            };
        });
        recordStatus(true);
        return result;
    } catch (e) {
        if (e.metaCode) recordStatus(false, e.message);
        throw e;
    }
}

/** Ad sets or ads (optionally inside one campaign) with their numbers for the period */
async function breakdown({ level, start, end, campaignId } = {}) {
    if (!['adset', 'ad'].includes(level)) throw httpError('level must be adset or ad');
    const conn = await connection();
    const range = resolveRange(start, end);
    const cid = clean(campaignId);
    if (cid && !/^\d{5,30}$/.test(cid)) throw httpError('Wrong campaign id');
    const ck = `bd|${conn.adAccountId}|${level}|${cid}|${range.since}|${range.until}`;

    return cached(ck, ttlFor(range), async () => {
        const filtering = cid ? JSON.stringify([{ field: 'campaign.id', operator: 'EQUAL', value: cid }]) : undefined;
        const edge = cid ? `${cid}/${level === 'adset' ? 'adsets' : 'ads'}` : `act_${conn.adAccountId}/${level === 'adset' ? 'adsets' : 'ads'}`;
        const metaFields = level === 'adset'
            ? 'id,name,campaign_id,effective_status,daily_budget,lifetime_budget,start_time,end_time,optimization_goal,created_time,campaign{objective,name}'
            : 'id,name,campaign_id,adset_id,effective_status,created_time,updated_time,adset{name,end_time},campaign{objective,name},creative{id,title,body,thumbnail_url,image_url,object_type}';

        // Ads: an account can hold thousands (archived ones too), and their creatives make every page heavy.
        // Only running ads are listed (to show the ones with no spend yet); ads that spent are read by id.
        const [rowsRaw, list] = await Promise.all([
            insights(conn, level, range, filtering ? { filtering } : {}),
            graphAll(conn, edge, { fields: metaFields, effective_status: level === 'ad' ? JSON.stringify(['ACTIVE']) : LIST_STATUSES, ...(level === 'ad' ? { limit: 100 } : {}) }),
        ]);
        if (level === 'ad') {
            const known = new Set(list.map((x) => x.id));
            const missing = [...new Set(rowsRaw.map((r) => r.ad_id).filter((id) => id && !known.has(id)))];
            if (missing.length) list.push(...(await graphByIds(conn, edge, missing, metaFields, { effective_status: LIST_STATUSES })));
        }

        const meta = new Map(list.map((x) => [x.id, x]));
        const rows = new Map();
        for (const r of rowsRaw) {
            const id = r[`${level}_id`];
            rows.set(id, { id, name: r[`${level}_name`], campaignId: r.campaign_id, campaignName: r.campaign_name, adsetId: r.adset_id, adsetName: r.adset_name, m: metricsOf(r) });
        }
        for (const x of list) {
            const stop = level === 'adset' ? x.end_time : x.adset?.end_time;
            if (!rows.has(x.id) && statusGroup(x.effective_status, stop) === 'active') {
                rows.set(x.id, { id: x.id, name: x.name, campaignId: x.campaign_id, campaignName: x.campaign?.name, adsetId: x.adset_id, adsetName: x.adset?.name, m: emptyMetrics() });
            }
        }

        const items = [...rows.values()].map((r) => {
            const x = meta.get(r.id);
            const stop = level === 'adset' ? x?.end_time : x?.adset?.end_time;
            const objective = x?.campaign?.objective;
            const base = {
                id: r.id,
                name: x?.name || r.name,
                campaignId: r.campaignId || x?.campaign_id,
                campaignName: r.campaignName || x?.campaign?.name || '',
                status: x?.effective_status || 'DELETED',
                statusGroup: x ? statusGroup(x.effective_status, stop) : 'ended',
                result: resultOf(r.m, objective),
                ...r.m,
            };
            if (level === 'adset') {
                return {
                    ...base,
                    ...budgetOf(x),
                    optimization: x?.optimization_goal ? String(x.optimization_goal).replace(/_/g, ' ').toLowerCase() : '',
                    startTime: x?.start_time || x?.created_time || null,
                    stopTime: x?.end_time || null,
                };
            }
            return {
                ...base,
                adsetId: r.adsetId || x?.adset_id,
                adsetName: r.adsetName || x?.adset?.name || '',
                createdTime: x?.created_time || null,
                thumbnail: x?.creative?.thumbnail_url || x?.creative?.image_url || null,
                title: x?.creative?.title || '',
                body: x?.creative?.body || '',
                format: x?.creative?.object_type || '',
            };
        }).sort((a, b) => b.spend - a.spend || String(a.name).localeCompare(String(b.name)));

        return { range, level, campaignId: cid || null, items, fetchedAt: new Date().toISOString() };
    });
}

/** Test button: read the ad account with the saved values */
async function test() {
    const conn = await connection();
    try {
        const account = await fetchAccount(conn);
        await prisma.courierSetting.update({
            where: { courier: ROW },
            data: { config: { adAccountId: conn.adAccountId, apiVersion: conn.apiVersion, accountName: account.name || '', currency: account.currency || '' } },
        }).catch(() => {});
        await recordStatus(true);
        return account;
    } catch (e) {
        await recordStatus(false, e.message);
        throw e;
    }
}

function clearCache() {
    reportCache.clear();
}

module.exports = {
    NOT_CONNECTED, view, save, remove, revealToken, test, overview, breakdown, clearCache,
    _internal: { metricsOf, finish, statusGroup, resultOf, resolveRange, previousOf, pick },
    // used by adSpendSync (daily spend per campaign) and the campaign picker
    raw: { connection, graphAll, statusGroup, LIST_STATUSES },
};
