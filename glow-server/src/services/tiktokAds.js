/**
 * TikTok Ads through the TikTok Business (Marketing) API, read only.
 *
 * - Connection: Advertiser ID + a long-term access token of a TikTok For Business app that has the
 *   "Ads Management" and "Reporting" scopes, saved from the admin panel (Pixel, GTM & GA page).
 *   The token is stored encrypted in CourierSettings under the row "tiktok_ads", like Meta's.
 * - Spend per campaign per day is copied into AdCampaignSpends by adSpendSync (platform TIKTOK).
 * - Campaigns (budget, status) and their results are read live and cached briefly.
 */
const crypto = require('crypto');
const axios = require('axios');
const prisma = require('../utils/db');

const ROW = 'tiktok_ads';
const BASE = 'https://business-api.tiktok.com/open_api/v1.3';
const MAX_PAGES = 50;
const REPORT_DAYS = 30; // the daily report accepts at most 30 days a call

const httpError = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());
const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const DAY = 86400000;
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const minDay = (a, b) => (a < b ? a : b);

// ---------------------------------------------------------------- encryption
function key() {
    const secret = ['FRAUD_CHECK_SECRET', 'JWT_SECRET', 'BETTER_AUTH_SECRET'].map((k) => clean(process.env[k])).find(Boolean);
    if (!secret) throw httpError('Server secret is missing (JWT_SECRET)', 500);
    return crypto.createHash('sha256').update(`tiktok-ads:${secret}`).digest();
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
async function read(force = false) {
    if (!force && settingsCache && Date.now() - settingsCache.at < 60000) return settingsCache;
    const row = await prisma.courierSetting.findUnique({ where: { courier: ROW } }).catch(() => null);
    let secrets = {};
    if (row?.secrets) {
        try { secrets = decrypt(row.secrets); } catch (e) { console.error('[tiktok-ads] saved token cannot be read:', e.message); }
    }
    const values = {
        advertiserId: clean(row?.config?.advertiserId).replace(/\D/g, ''),
        accessToken: clean(secrets.accessToken),
        accountName: clean(row?.config?.accountName),
        currency: clean(row?.config?.currency),
        timezone: clean(row?.config?.timezone),
    };
    settingsCache = { at: Date.now(), row, values };
    return settingsCache;
}

const NOT_CONNECTED = 'TikTok Ads is not connected. Add the Advertiser ID and access token in Analytics → Pixel, GTM & GA → TikTok Ads.';
async function connection() {
    const { values } = await read();
    if (!values.accessToken || !values.advertiserId) throw httpError(NOT_CONNECTED, 400, { notConnected: true });
    return values;
}
async function connected() {
    try { return await connection(); } catch (_) { return null; }
}

const mask = (v) => (v ? `••••${v.slice(-6)}` : '');
async function view() {
    const c = await read(true);
    return {
        connected: Boolean(c.values.accessToken && c.values.advertiserId),
        advertiserId: c.values.advertiserId,
        accountName: c.values.accountName,
        currency: c.values.currency,
        timezone: c.values.timezone,
        tokenSet: Boolean(c.values.accessToken),
        tokenMasked: mask(c.values.accessToken),
        lastStatus: c.row?.lastStatus || null,
        lastError: c.row?.lastError || null,
        lastTestedAt: c.row?.lastTestedAt || null,
    };
}

// ---------------------------------------------------------------- API
async function api(conn, path, params = {}) {
    const query = {};
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) query[k] = typeof v === 'object' ? JSON.stringify(v) : v;
    let res;
    try {
        res = await axios.get(`${BASE}${path}`, { params: query, headers: { 'Access-Token': conn.accessToken }, timeout: 30000 });
    } catch (e) {
        throw httpError(`TikTok could not be reached: ${e.response?.data?.message || e.message}`, 502);
    }
    const body = res.data || {};
    if (body.code !== 0) {
        const auth = [40001, 40100, 40102, 40104, 40105].includes(body.code);
        throw httpError(`TikTok: ${body.message || 'request failed'}${auth ? ' (check the access token and that it can read this advertiser)' : ''}`, auth ? 401 : 502, { tiktokCode: body.code });
    }
    return body.data || {};
}
async function apiAll(conn, path, params = {}) {
    const out = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await api(conn, path, { ...params, page, page_size: params.page_size || 1000 });
        out.push(...(data.list || []));
        const total = data.page_info?.total_page || 1;
        if (page >= total) break;
    }
    return out;
}

async function fetchAdvertiser(conn) {
    const data = await api(conn, '/advertiser/info/', { advertiser_ids: [conn.advertiserId], fields: ['name', 'currency', 'timezone', 'status'] });
    const a = (data.list || [])[0];
    if (!a) throw httpError('This token cannot read that Advertiser ID', 403);
    return { id: conn.advertiserId, name: a.name || '', currency: a.currency || 'USD', timezone: a.timezone || '', status: a.status || '' };
}

async function save(body = {}) {
    const current = await read(true);
    const accessToken = clean(body.accessToken).replace(/\s+/g, '') || current.values.accessToken;
    const advertiserId = clean(body.advertiserId).replace(/\D/g, '') || current.values.advertiserId;
    if (!advertiserId) throw httpError('Enter the Advertiser ID (TikTok Ads Manager → account menu)');
    if (!/^\d{6,25}$/.test(advertiserId)) throw httpError('The Advertiser ID is a number, for example 7012345678901234567');
    if (!accessToken) throw httpError('Paste the access token of your TikTok For Business app');
    if (!/^[A-Za-z0-9_\-.]{20,}$/.test(accessToken)) throw httpError('This does not look like a TikTok access token');
    const account = await fetchAdvertiser({ accessToken, advertiserId });
    const data = {
        enabled: true,
        config: { advertiserId, accountName: account.name, currency: account.currency, timezone: account.timezone },
        secrets: encrypt({ accessToken }),
        lastStatus: 'ok',
        lastError: null,
        lastTestedAt: new Date(),
    };
    await prisma.courierSetting.upsert({ where: { courier: ROW }, update: data, create: { courier: ROW, ...data } });
    settingsCache = null;
    cache.clear();
    return { settings: await view(), account };
}
async function remove() {
    await prisma.courierSetting.deleteMany({ where: { courier: ROW } });
    settingsCache = null;
    cache.clear();
}
async function revealToken() {
    return (await read(true)).values.accessToken;
}
async function test() {
    const conn = await connection();
    try {
        const a = await fetchAdvertiser(conn);
        await prisma.courierSetting.update({ where: { courier: ROW }, data: { lastStatus: 'ok', lastError: null, lastTestedAt: new Date(), config: { advertiserId: conn.advertiserId, accountName: a.name, currency: a.currency, timezone: a.timezone } } }).catch(() => {});
        settingsCache = null;
        return a;
    } catch (e) {
        await prisma.courierSetting.update({ where: { courier: ROW }, data: { lastStatus: 'error', lastError: String(e.message).slice(0, 500), lastTestedAt: new Date() } }).catch(() => {});
        settingsCache = null;
        throw e;
    }
}

// ---------------------------------------------------------------- reports
/** spend per campaign per day and the whole account per day, in the advertiser's currency */
async function dailySpend(conn, since, until) {
    const rows = [];
    for (let a = since; a <= until; a = addDays(a, REPORT_DAYS)) {
        const b = minDay(addDays(a, REPORT_DAYS - 1), until);
        const [camp, acct] = await Promise.all([
            apiAll(conn, '/report/integrated/get/', {
                advertiser_id: conn.advertiserId, report_type: 'BASIC', data_level: 'AUCTION_CAMPAIGN',
                dimensions: ['campaign_id', 'stat_time_day'], metrics: ['spend', 'campaign_name'], start_date: a, end_date: b,
            }),
            apiAll(conn, '/report/integrated/get/', {
                advertiser_id: conn.advertiserId, report_type: 'BASIC', data_level: 'AUCTION_ADVERTISER',
                dimensions: ['advertiser_id', 'stat_time_day'], metrics: ['spend'], start_date: a, end_date: b,
            }),
        ]);
        for (const r of camp) rows.push({ campaignId: String(r.dimensions?.campaign_id), campaignName: r.metrics?.campaign_name || '', date: String(r.dimensions?.stat_time_day || '').slice(0, 10), spend: num(r.metrics?.spend) });
        for (const r of acct) rows.push({ campaignId: '__account__', campaignName: 'Whole TikTok ad account', date: String(r.dimensions?.stat_time_day || '').slice(0, 10), spend: num(r.metrics?.spend) });
    }
    return { rows, currency: conn.currency || 'USD' };
}

const cache = new Map();
async function cached(k, ttl, fn) {
    const hit = cache.get(k);
    if (hit && hit.until > Date.now()) return hit.promise;
    const promise = fn();
    cache.set(k, { until: Date.now() + ttl, promise });
    promise.catch(() => cache.delete(k));
    return promise;
}

const statusGroup = (s) => {
    const x = String(s || '').toUpperCase();
    if (x === 'ENABLE' || x === 'CAMPAIGN_STATUS_ENABLE') return 'active';
    if (x === 'DISABLE' || x.includes('DISABLE')) return 'paused';
    if (x.includes('DELETE')) return 'ended';
    return 'other';
};

/** campaigns with budget, status and the numbers of [start, end] */
async function campaigns(start, end) {
    const conn = await connection();
    return cached(`c|${start}|${end}`, 5 * 60 * 1000, async () => {
        const [list, adgroups, stats] = await Promise.all([
            apiAll(conn, '/campaign/get/', { advertiser_id: conn.advertiserId, fields: ['campaign_id', 'campaign_name', 'budget', 'budget_mode', 'operation_status', 'objective_type', 'create_time'] }),
            apiAll(conn, '/adgroup/get/', { advertiser_id: conn.advertiserId, fields: ['adgroup_id', 'campaign_id', 'budget', 'budget_mode', 'operation_status'] }).catch(() => []),
            apiAll(conn, '/report/integrated/get/', {
                advertiser_id: conn.advertiserId, report_type: 'BASIC', data_level: 'AUCTION_CAMPAIGN',
                dimensions: ['campaign_id'], metrics: ['spend', 'campaign_name', 'conversion', 'complete_payment', 'clicks', 'impressions'],
                start_date: start, end_date: end,
            }).catch(() => []),
        ]);
        const statOf = new Map(stats.map((r) => [String(r.dimensions?.campaign_id), r.metrics || {}]));
        const groups = new Map();
        for (const g of adgroups) {
            const k = String(g.campaign_id);
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k).push(g);
        }
        const seen = new Set();
        const out = list.map((c) => {
            const id = String(c.campaign_id);
            seen.add(id);
            const m = statOf.get(id) || {};
            const gs = groups.get(id) || [];
            const running = gs.filter((g) => statusGroup(g.operation_status) === 'active');
            const cbo = c.budget_mode === 'BUDGET_MODE_DAY' && num(c.budget) > 0;
            const daily = cbo ? num(c.budget) : running.filter((g) => g.budget_mode === 'BUDGET_MODE_DAY').reduce((t, g) => t + num(g.budget), 0) || null;
            const results = num(m.complete_payment) || num(m.conversion);
            return {
                id, name: c.campaign_name, status: statusGroup(c.operation_status), objective: c.objective_type || '',
                budgetType: cbo ? 'CBO' : 'ABO', dailyBudget: daily !== null ? r2(daily) : null,
                adsets: gs.length, runningAdsets: running.length,
                spend: r2(num(m.spend)), results, resultType: num(m.complete_payment) ? 'Purchases' : 'Conversions',
                costPerResult: results ? r2(num(m.spend) / results) : null, clicks: num(m.clicks), impressions: num(m.impressions),
                start: c.create_time ? String(c.create_time).slice(0, 10) : null,
            };
        });
        // deleted campaigns that still spent in the range
        for (const [id, m] of statOf) {
            if (seen.has(id) || !num(m.spend)) continue;
            out.push({ id, name: m.campaign_name || `Campaign ${id}`, status: 'ended', budgetType: null, dailyBudget: null, adsets: 0, runningAdsets: 0, spend: r2(num(m.spend)), results: num(m.complete_payment) || num(m.conversion), resultType: 'Conversions', costPerResult: null });
        }
        return { currency: conn.currency || 'USD', campaigns: out.sort((a, b) => b.spend - a.spend) };
    });
}

module.exports = { NOT_CONNECTED, view, save, remove, revealToken, test, connection, connected, dailySpend, campaigns, statusGroup };
