/**
 * Ad spend, automatically.
 *
 *  1. Meta (Facebook / Instagram) and Google (Search / YouTube, through GA4) report what every
 *     campaign spent each day. That is copied into AdCampaignSpends (one row per campaign per
 *     day, plus "__account__" = the whole ad account that day) so reports never wait on Meta.
 *  2. A marketer links campaigns to the products they advertise (AdCampaignLinks). The Ads P&L
 *     gives each product the spend of its campaigns; a campaign linked to two products on a day
 *     is split evenly.
 *  3. What the Ads P&L charges the products each day (linked campaigns + manual entries) is
 *     posted to accounting as one expense voucher per day, ADS-YYYYMMDD, under "Ad Spend (Auto)".
 *     Spend on campaigns not linked to any product is not booked; the Ad Spend page shows it.
 *
 * Money: the ad account's currency is kept as reported. USD becomes taka with the store's
 * dollar rate (StoreSettings.adUsdRate); a BDT account is used as is. Each day keeps the rate
 * it was first read with, so changing the rate later does not rewrite old days unless asked.
 *
 * A manual Ad Spend entry for Facebook / Instagram (Google / YouTube) is ignored on days the
 * Meta (Google) connection already covers, so the same money is never counted twice.
 */
const prisma = require('../utils/db');
const metaAds = require('./metaAds');
const googleAds = require('./googleAdsReport');
const tiktokAds = require('./tiktokAds');

const DAY = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ACCOUNT = '__account__';
const PLATFORMS = ['META', 'GOOGLE', 'TIKTOK'];
const LABEL = { META: 'Meta (Facebook / Instagram)', GOOGLE: 'Google / YouTube', TIKTOK: 'TikTok' };
const SHORT = { META: 'Facebook', GOOGLE: 'Google', TIKTOK: 'TikTok' };
// manual entry platform -> the connection that reports the same money
const COVERED_BY = { Facebook: 'META', Instagram: 'META', Google: 'GOOGLE', YouTube: 'GOOGLE', TikTok: 'TIKTOK' };
const MAX_HISTORY_DAYS = 36 * 31; // Meta keeps about 37 months of insights
const CHUNK_DAYS = 90;
const RECENT_DAYS = 3; // the platforms still adjust the last few days
const RECENT_TTL_MS = 30 * 60 * 1000;
const AD_HEAD = 'Ad Spend (Auto from Meta & Google)';
const VOUCHER = 'ADS-';

const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const asDate = (d) => new Date(`${d}T00:00:00.000Z`);
const dayStr = (date) => new Date(date).toISOString().slice(0, 10);
const addDays = (d, n) => dayStr(asDate(d).getTime() + n * DAY);
const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const minDay = (a, b) => (a < b ? a : b);
const maxDay = (a, b) => (a > b ? a : b);
const eachDay = (start, end) => {
    const out = [];
    for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
    return out;
};

// ------------------------------------------------------------------ dollar rate
// Rate history (UsdRateHistory): each row is a rate from a day on. A day always uses the rate that was in
// force on it, so a new rate never changes the days before it.
let rateCache = null;
let rateCacheAt = 0;

/** the history, oldest first. The first time, it is built from the rates the synced days already carry. */
async function rateHistory() {
    if (rateCache && Date.now() - rateCacheAt < 60 * 1000) return rateCache;
    let rows = await prisma.usdRateHistory.findMany({ orderBy: { fromDay: 'asc' } });
    if (!rows.length) {
        const days = await prisma.$queryRaw`SELECT to_char(date, 'YYYY-MM-DD') AS d, MAX("usdRate")::float AS r FROM "AdCampaignSpends" GROUP BY 1 ORDER BY 1`;
        const seed = [];
        let last = null;
        for (const x of days) {
            if (x.r > 0 && x.r !== last) { seed.push({ fromDay: x.d, rate: x.r, setBy: 'from synced days' }); last = x.r; }
        }
        const s = await prisma.storeSetting.findUnique({ where: { id: 1 }, select: { adUsdRate: true } }).catch(() => null);
        const current = num(s?.adUsdRate);
        if (current > 0 && current !== last) seed.push({ fromDay: seed.length ? bdToday() : '2000-01-01', rate: current, setBy: 'store setting' });
        if (seed.length) {
            seed[0].fromDay = '2000-01-01'; // the first rate also covers every day before it
            await prisma.usdRateHistory.createMany({ data: seed, skipDuplicates: true });
            rows = await prisma.usdRateHistory.findMany({ orderBy: { fromDay: 'asc' } });
        }
    }
    rateCache = rows.map((r) => ({ id: r.id, fromDay: r.fromDay, rate: num(r.rate), setBy: r.setBy, setAt: r.updatedAt }));
    rateCacheAt = Date.now();
    return rateCache;
}

/** rate in force on a day (YYYY-MM-DD); null when no rate was ever set */
function rateIn(history, day) {
    let r = null;
    for (const h of history) {
        if (h.fromDay <= day) r = h.rate;
        else break;
    }
    return r ?? (history[0] ? history[0].rate : null);
}
async function rateOn(day) {
    return rateIn(await rateHistory(), day);
}
/** today's rate */
async function getRate() {
    return rateOn(bdToday());
}

const convert = (spend, currency, rate) => {
    const c = String(currency || 'USD').toUpperCase();
    if (c === 'BDT') return { usd: rate ? r2(spend / rate) : 0, bdt: r2(spend) };
    return { usd: r2(spend), bdt: r2(spend * rate) };
};

/** synced days [from, until] (until = null: no end) priced again at what the history says for each day */
async function repriceDays(from, until) {
    const history = await rateHistory();
    const where = { date: { gte: asDate(from), ...(until ? { lte: asDate(until) } : {}) } };
    const rows = await prisma.adCampaignSpend.findMany({ where, select: { id: true, date: true, spend: true, currency: true, usdRate: true } });
    let changed = 0;
    for (const row of rows) {
        const rate = rateIn(history, dayStr(row.date));
        if (!rate || num(row.usdRate) === rate) continue;
        const { usd, bdt } = convert(num(row.spend), row.currency, rate);
        await prisma.adCampaignSpend.update({ where: { id: row.id }, data: { usdRate: rate, usdAmount: usd, bdtAmount: bdt } });
        changed += 1;
    }
    const today = bdToday();
    if (changed && from <= today) await postAdExpenses(from, until && until < today ? until : today);
    return changed;
}

/**
 * New rate from a day on (default today). Days before `from` keep their rate; days from `from` up to the
 * next rate change take the new one.
 */
async function setRate(rate, from, by = null) {
    const value = r2(num(rate));
    if (!(value > 0) || value > 1000) throw Object.assign(new Error('Enter the dollar rate in taka (for example 130)'), { status: 400 });
    const today = bdToday();
    const day = ISO.test(from || '') ? from : today;
    if (day > today) throw Object.assign(new Error('The rate can start today or on an earlier day'), { status: 400 });
    await rateHistory(); // make sure the old rates are recorded before adding the new one
    await prisma.usdRateHistory.upsert({ where: { fromDay: day }, update: { rate: value, setBy: by }, create: { fromDay: day, rate: value, setBy: by } });
    rateCache = null;
    const history = await rateHistory();
    const next = history.find((h) => h.fromDay > day);
    const changed = await repriceDays(day, next ? addDays(next.fromDay, -1) : null);
    await prisma.storeSetting.update({ where: { id: 1 }, data: { adUsdRate: rateIn(history, today) } }).catch(() => null);
    return { rate: value, from: day, until: next ? addDays(next.fromDay, -1) : null, rowsUpdated: changed };
}

/** take a rate change back: its days go back to the rate before it */
async function removeRate(fromDay) {
    const history = await rateHistory();
    const i = history.findIndex((h) => h.fromDay === fromDay);
    if (i < 0) throw Object.assign(new Error('No rate starts on that day'), { status: 404 });
    if (history.length === 1) throw Object.assign(new Error('Keep at least one rate'), { status: 400 });
    await prisma.usdRateHistory.delete({ where: { fromDay } });
    rateCache = null;
    const next = history[i + 1];
    const changed = await repriceDays(fromDay, next ? addDays(next.fromDay, -1) : null);
    const fresh = await rateHistory();
    await prisma.storeSetting.update({ where: { id: 1 }, data: { adUsdRate: rateIn(fresh, bdToday()) } }).catch(() => null);
    return { rowsUpdated: changed };
}

/**
 * The rate a range really cost at: synced spend in taka ÷ in dollars over those days (each day at its own rate).
 * Without synced spend it is the average of the days' rates.
 */
async function rangeRate(start, end, platform = null) {
    const where = { date: { gte: asDate(start), lte: asDate(end) }, campaignId: ACCOUNT, currency: 'USD', ...(platform ? { platform } : {}) };
    const agg = await prisma.adCampaignSpend.aggregate({ where, _sum: { usdAmount: true, bdtAmount: true } });
    const usd = num(agg._sum.usdAmount);
    if (usd > 0) return r2(num(agg._sum.bdtAmount) / usd);
    const history = await rateHistory();
    const days = eachDay(start, end);
    const rates = days.map((d) => rateIn(history, d)).filter(Boolean);
    return rates.length ? r2(rates.reduce((s, x) => s + x, 0) / rates.length) : null;
}

// ------------------------------------------------------------------ connections
async function metaConn() {
    try { return await metaAds.raw.connection(); } catch (_) { return null; }
}
async function googleConnected() {
    // GA4 connected on the Pixel, GTM & GA page (Google Ads cost appears once Google Ads is linked in GA4)
    try { return Boolean(await require('./gaConfig').get()); } catch (_) { return false; }
}

// ------------------------------------------------------------------ read from the platforms
/** Meta: spend per campaign per day and the account total per day, in the account currency */
async function fetchMeta(conn, since, until) {
    const range = JSON.stringify({ since, until });
    const [campaignRows, accountRows] = await Promise.all([
        metaAds.raw.graphAll(conn, `act_${conn.adAccountId}/insights`, { level: 'campaign', fields: 'campaign_id,campaign_name,spend', time_range: range, time_increment: 1 }),
        metaAds.raw.graphAll(conn, `act_${conn.adAccountId}/insights`, { level: 'account', fields: 'spend', time_range: range, time_increment: 1 }),
    ]);
    const out = [];
    for (const r of campaignRows) out.push({ campaignId: String(r.campaign_id), campaignName: r.campaign_name || '', date: r.date_start, spend: num(r.spend) });
    for (const r of accountRows) out.push({ campaignId: ACCOUNT, campaignName: 'Whole ad account', date: r.date_start, spend: num(r.spend) });
    return { rows: out, currency: conn.currency || 'USD' };
}

const gaDay = (v) => `${String(v).slice(0, 4)}-${String(v).slice(4, 6)}-${String(v).slice(6, 8)}`;

/** Google Ads cost per campaign per day as GA4 reports it (needs Google Ads linked in GA4) */
async function fetchGoogle(since, until) {
    const { run, notSetFilter } = googleAds.raw;
    const dateRanges = [{ startDate: since, endDate: until }];
    const [camp, total] = await Promise.all([
        run({
            dateRanges,
            dimensions: [{ name: 'date' }, { name: 'sessionGoogleAdsCampaignId' }, { name: 'sessionGoogleAdsCampaignName' }],
            metrics: [{ name: 'advertiserAdCost' }],
            dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
        }),
        run({
            dateRanges,
            dimensions: [{ name: 'date' }],
            metrics: [{ name: 'advertiserAdCost' }],
            dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
        }),
    ]);
    const out = [];
    for (const r of camp.rows || []) {
        const name = r.dimensionValues[2].value;
        out.push({
            campaignId: String(r.dimensionValues[1].value),
            campaignName: !name || name === '(not set)' ? `Campaign ${r.dimensionValues[1].value}` : name,
            date: gaDay(r.dimensionValues[0].value),
            spend: num(r.metricValues[0].value),
        });
    }
    for (const r of total.rows || []) out.push({ campaignId: ACCOUNT, campaignName: 'Whole Google Ads account', date: gaDay(r.dimensionValues[0].value), spend: num(r.metricValues[0].value) });
    return { rows: out, currency: camp.metadata?.currencyCode || total.metadata?.currencyCode || 'USD' };
}

/** replace the stored days [since, until] of one platform with what it reports now */
async function store(platform, since, until, fetched) {
    // every day at the rate that was in force on it (rate history)
    const history = await rateHistory();
    const seen = new Set();
    const data = [];
    for (const r of fetched.rows) {
        if (!ISO.test(r.date) || r.date < since || r.date > until) continue;
        const k = `${r.campaignId}|${r.date}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (!(r.spend > 0)) continue;
        const dayRate = rateIn(history, r.date) || 0;
        const { usd, bdt } = convert(r.spend, fetched.currency, dayRate);
        data.push({
            platform, campaignId: r.campaignId, campaignName: String(r.campaignName || '').slice(0, 250), date: asDate(r.date),
            spend: r2(r.spend), currency: String(fetched.currency || 'USD').toUpperCase(), usdRate: dayRate, usdAmount: usd, bdtAmount: bdt,
        });
    }
    await prisma.$transaction([
        prisma.adCampaignSpend.deleteMany({ where: { platform, date: { gte: asDate(since), lte: asDate(until) } } }),
        prisma.adCampaignSpend.createMany({ data }),
    ]);
    return data.length;
}

async function syncRange(platform, since, until, conn) {
    for (let a = since; a <= until; a = addDays(a, CHUNK_DAYS)) {
        const b = minDay(addDays(a, CHUNK_DAYS - 1), until);
        const fetched = platform === 'META' ? await fetchMeta(conn, a, b) : platform === 'TIKTOK' ? await tiktokAds.dailySpend(await tiktokAds.connection(), a, b) : await fetchGoogle(a, b);
        await store(platform, a, b, fetched);
    }
}

const running = new Map();

/**
 * Make sure [start, end] is in the database for every connected platform: days never read
 * are fetched, and the last few days are read again when older than 30 minutes.
 * force = read the whole range again (the Refresh button).
 */
async function ensureSynced(start, end, { force = false } = {}) {
    const today = bdToday();
    let s = ISO.test(start || '') ? start : today;
    let e = ISO.test(end || '') ? end : today;
    e = minDay(e, today);
    s = maxDay(s, addDays(today, -MAX_HISTORY_DAYS));
    if (s > e) return { synced: [] };

    const result = { synced: [], errors: [] };
    const conn = await metaConn();
    const google = await googleConnected();
    const tiktok = await tiktokAds.connected();
    for (const platform of PLATFORMS) {
        if (platform === 'META' && !conn) continue;
        if (platform === 'GOOGLE' && !google) continue;
        if (platform === 'TIKTOK' && !tiktok) continue;
        const key = `${platform}|${s}|${e}|${force}`;
        if (running.has(key)) {
            await running.get(key).catch(() => {});
            continue;
        }
        const job = (async () => {
            const state = await prisma.adSyncState.findUnique({ where: { platform } });
            const from = state ? dayStr(state.syncedFrom) : null;
            const until = state ? dayStr(state.syncedUntil) : null;
            const todo = [];
            if (!state || force) todo.push([s, e]);
            else {
                if (s < from) todo.push([s, addDays(from, -1)]);
                if (e > until) todo.push([addDays(until, 1), e]);
                const recentFrom = maxDay(s, addDays(today, -RECENT_DAYS));
                const stale = Date.now() - new Date(state.syncedAt).getTime() > RECENT_TTL_MS;
                if (recentFrom <= e && stale) todo.push([recentFrom, e]);
            }
            if (!todo.length) return;
            try {
                for (const [a, b] of todo) await syncRange(platform, a, b, conn);
                const newFrom = from ? minDay(from, s) : s;
                const newUntil = until ? maxDay(until, e) : e;
                const touchedRecent = todo.some(([, b]) => b >= addDays(today, -RECENT_DAYS));
                await prisma.adSyncState.upsert({
                    where: { platform },
                    create: { platform, syncedFrom: asDate(newFrom), syncedUntil: asDate(newUntil), syncedAt: new Date(), lastError: null },
                    update: { syncedFrom: asDate(newFrom), syncedUntil: asDate(newUntil), ...(touchedRecent || !state ? { syncedAt: new Date() } : {}), lastError: null },
                });
                // post to accounting after the covered days are saved, so manual entries of the same money are skipped
                for (const [a, b] of todo) await postAdExpenses(a, b);
                result.synced.push(platform);
            } catch (err) {
                const msg = String(err?.message || err).slice(0, 300);
                result.errors.push({ platform, message: msg });
                await prisma.adSyncState.upsert({
                    where: { platform },
                    create: { platform, syncedFrom: asDate(s), syncedUntil: asDate(addDays(s, -1)), syncedAt: new Date(0), lastError: msg },
                    update: { lastError: msg },
                }).catch(() => {});
            }
        })();
        running.set(key, job);
        try { await job; } finally { running.delete(key); }
    }
    return result;
}

/** for each platform: is it connected, which days are read, last error */
async function syncStatus() {
    const [conn, google, tiktok, states] = await Promise.all([metaConn(), googleConnected(), tiktokAds.connected(), prisma.adSyncState.findMany()]);
    const byP = new Map(states.map((x) => [x.platform, x]));
    return PLATFORMS.map((p) => {
        const st = byP.get(p);
        const connected = p === 'META' ? Boolean(conn) : p === 'TIKTOK' ? Boolean(tiktok) : google;
        return {
            platform: p, label: LABEL[p], connected,
            currency: p === 'META' ? conn?.currency || '' : p === 'TIKTOK' ? tiktok?.currency || '' : '',
            syncedFrom: st && st.syncedUntil >= st.syncedFrom ? dayStr(st.syncedFrom) : null,
            syncedUntil: st && st.syncedUntil >= st.syncedFrom ? dayStr(st.syncedUntil) : null,
            syncedAt: st && new Date(st.syncedAt).getTime() > 0 ? st.syncedAt : null,
            lastError: st?.lastError || null,
        };
    });
}

/** days each platform covers, for skipping manual entries of the same money */
async function coverage() {
    const [conn, google, tiktok, states] = await Promise.all([metaConn(), googleConnected(), tiktokAds.connected(), prisma.adSyncState.findMany()]);
    const out = {};
    for (const st of states) {
        const connected = st.platform === 'META' ? Boolean(conn) : st.platform === 'TIKTOK' ? Boolean(tiktok) : google;
        if (!connected || st.syncedUntil < st.syncedFrom) continue;
        out[st.platform] = { from: dayStr(st.syncedFrom), until: dayStr(st.syncedUntil) };
    }
    return out;
}
const coveredOn = (cov, platform, day) => {
    const p = COVERED_BY[platform];
    const c = p && cov[p];
    return Boolean(c && day >= c.from && day <= c.until);
};

// ------------------------------------------------------------------ manual entries, day by day
/** manual Ad Spend entries spread evenly over their days, skipping days a connection covers */
async function manualDaily(start, end, { productId = null, createdByAuthId = null } = {}) {
    const cov = await coverage();
    const entries = await prisma.adSpend.findMany({
        where: {
            startDate: { lte: asDate(end) },
            endDate: { gte: asDate(start) },
            ...(productId ? { productId } : {}),
            ...(createdByAuthId ? { createdByAuthId } : {}),
        },
        include: { product: { select: { productName: true, images: true, sku: true } } },
    });
    const out = [];
    for (const s of entries) {
        const s0 = dayStr(s.startDate);
        const s1 = dayStr(s.endDate);
        const n = eachDay(s0, s1).length;
        for (const d of eachDay(maxDay(s0, start), minDay(s1, end))) {
            if (coveredOn(cov, s.platform, d)) continue;
            out.push({
                productId: s.productId, product: s.product, date: d, platform: s.platform, source: 'manual', entryNo: s.entryNo,
                usd: num(s.usdAmount) / n, bdt: num(s.bdtAmount) / n,
            });
        }
    }
    return out;
}

/**
 * Spend per product per day for the Ads P&L: linked campaigns (auto) + manual entries.
 * Also returns spend on campaigns that are not linked to any product on that day.
 */
async function productSpend(start, end, { productId = null, createdByAuthId = null } = {}) {
    const links = await prisma.adCampaignLink.findMany({
        where: {
            ...(createdByAuthId ? { createdByAuthId } : {}),
        },
        include: { product: { select: { productName: true, images: true, sku: true } } },
    });
    const byCampaign = new Map();
    for (const l of links) {
        const k = `${l.platform}|${l.campaignId}`;
        if (!byCampaign.has(k)) byCampaign.set(k, []);
        byCampaign.get(k).push(l);
    }
    const spends = await prisma.adCampaignSpend.findMany({
        where: { date: { gte: asDate(start), lte: asDate(end) }, campaignId: { not: ACCOUNT } },
        select: { platform: true, campaignId: true, campaignName: true, date: true, usdAmount: true, bdtAmount: true },
    });
    const rows = [];
    const unlinked = new Map();
    for (const s of spends) {
        const d = dayStr(s.date);
        const active = (byCampaign.get(`${s.platform}|${s.campaignId}`) || []).filter((l) => (!l.fromDate || dayStr(l.fromDate) <= d) && (!l.toDate || dayStr(l.toDate) >= d));
        if (!active.length) {
            if (!createdByAuthId) {
                const k = `${s.platform}|${s.campaignId}`;
                const u = unlinked.get(k) || { platform: s.platform, campaignId: s.campaignId, campaignName: s.campaignName, usd: 0, bdt: 0, days: 0 };
                u.usd += num(s.usdAmount);
                u.bdt += num(s.bdtAmount);
                u.days += 1;
                unlinked.set(k, u);
            }
            continue;
        }
        const share = 1 / active.length;
        for (const l of active) {
            if (productId && l.productId !== productId) continue;
            rows.push({
                productId: l.productId, product: l.product, date: d, platform: SHORT[s.platform], source: 'auto',
                campaignId: s.campaignId, campaignName: s.campaignName, linkId: l.id, split: active.length,
                usd: num(s.usdAmount) * share, bdt: num(s.bdtAmount) * share,
            });
        }
    }
    const manual = await manualDaily(start, end, { productId, createdByAuthId });
    return {
        rows: [...rows, ...manual],
        unlinked: [...unlinked.values()].map((u) => ({ ...u, usd: r2(u.usd), bdt: r2(u.bdt) })).sort((a, b) => b.bdt - a.bdt),
    };
}

/** whole-account spend per day per platform (what accounting books) */
async function accountDaily(start, end) {
    const rows = await prisma.adCampaignSpend.findMany({
        where: { date: { gte: asDate(start), lte: asDate(end) }, campaignId: ACCOUNT },
        select: { platform: true, date: true, usdAmount: true, bdtAmount: true, currency: true, spend: true },
    });
    return rows.map((r) => ({ platform: r.platform, date: dayStr(r.date), usd: num(r.usdAmount), bdt: num(r.bdtAmount), spend: num(r.spend), currency: r.currency }));
}

// ------------------------------------------------------------------ accounting
let headId = null;
async function adHead() {
    if (headId) return headId;
    const found = await prisma.accountHead.findFirst({ where: { title: { equals: AD_HEAD, mode: 'insensitive' } }, select: { id: true } });
    if (found) return (headId = found.id);
    const rows = await prisma.accountHead.findMany({ where: { code: { startsWith: 'AH-EXP-' } }, select: { code: true } });
    const max = rows.reduce((m, r) => Math.max(m, parseInt(r.code.slice(7), 10) || 0), 0);
    const head = await prisma.accountHead.create({
        data: {
            code: `AH-EXP-${String(max + 1).padStart(3, '0')}`, title: AD_HEAD, type: 'EXPENSE', isSystem: true,
            description: 'Posted automatically every day from Meta / Google ad spend and the Ad Spend page. Do not enter ad spend here by hand.',
        },
    });
    return (headId = head.id);
}

const voucherOf = (d) => `${VOUCHER}${d.replace(/-/g, '')}`;
const isAutoVoucher = (v) => /^ADS-\d{8}$/.test(String(v || ''));

/**
 * One expense voucher per day = what the Ads P&L charges the products that day: spend of the
 * campaigns linked to a product + manual entries. Campaigns not linked to any product are not
 * booked (an ad account can hold other businesses' campaigns); the Ad Spend page lists them.
 */
async function postAdExpenses(start, end) {
    const today = bdToday();
    end = minDay(end, today);
    if (!ISO.test(start || '') || start > end) return 0;
    const [{ rows }, head] = await Promise.all([productSpend(start, end), adHead()]);
    const perDay = new Map();
    for (const r of rows) {
        if (!perDay.has(r.date)) perDay.set(r.date, { bdt: 0, parts: new Map() });
        const b = perDay.get(r.date);
        b.bdt += r.bdt;
        const k = r.source === 'auto' ? `${r.platform} (linked campaigns)` : `${r.platform} (manual entry)`;
        const x = b.parts.get(k) || { usd: 0, bdt: 0 };
        x.usd += r.usd;
        x.bdt += r.bdt;
        b.parts.set(k, x);
    }
    const days = eachDay(start, end);
    const existing = await prisma.accountTransaction.findMany({ where: { voucherNo: { in: days.map(voucherOf) } }, select: { id: true, voucherNo: true, amount: true, note: true } });
    const byVoucher = new Map(existing.map((x) => [x.voucherNo, x]));
    let changed = 0;
    for (const d of days) {
        const v = voucherOf(d);
        const b = perDay.get(d);
        const amount = r2(b?.bdt || 0);
        const ex = byVoucher.get(v);
        if (!(amount > 0)) {
            if (ex) { await prisma.accountTransaction.delete({ where: { id: ex.id } }); changed++; }
            continue;
        }
        const note = `Auto: ad spend of ${d} (Ads P&L). ${[...b.parts.entries()].map(([k, x]) => `${k}: $${r2(x.usd)} = Tk ${r2(x.bdt)}`).join(' | ')}`;
        const data = { type: 'EXPENSE', accountHeadId: head, amount, date: new Date(`${d}T12:00:00.000+06:00`), paymentMethod: 'Card', reference: 'Auto from Ads', note };
        if (!ex) { await prisma.accountTransaction.create({ data: { ...data, voucherNo: v, createdById: 'system' } }); changed++; }
        else if (r2(num(ex.amount)) !== amount || ex.note !== note) { await prisma.accountTransaction.update({ where: { id: ex.id }, data }); changed++; }
    }
    return changed;
}

/** re-post every day the connections cover (after a campaign is linked, unlinked or re-dated) */
async function repostAll() {
    const cov = await coverage();
    const froms = Object.values(cov).map((c) => c.from);
    if (!froms.length) return 0;
    return postAdExpenses(froms.sort()[0], bdToday());
}

// ------------------------------------------------------------------ campaign lists for the picker
async function metaCampaigns() {
    const conn = await metaAds.raw.connection();
    const list = await metaAds.raw.graphAll(conn, `act_${conn.adAccountId}/campaigns`, {
        fields: 'id,name,effective_status,objective,start_time,stop_time,created_time',
        effective_status: metaAds.raw.LIST_STATUSES,
    });
    return list.map((c) => ({
        id: String(c.id), name: c.name, status: metaAds.raw.statusGroup(c.effective_status, c.stop_time),
        rawStatus: c.effective_status, start: c.start_time ? String(c.start_time).slice(0, 10) : null, stop: c.stop_time ? String(c.stop_time).slice(0, 10) : null,
    })).sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || String(b.start || '').localeCompare(String(a.start || '')));
}

/** GA4 has no campaign list: every campaign that spent in the last 180 days */
async function googleCampaigns() {
    const { run, notSetFilter } = googleAds.raw;
    const today = bdToday();
    const res = await run({
        dateRanges: [{ startDate: addDays(today, -180), endDate: today }],
        dimensions: [{ name: 'sessionGoogleAdsCampaignId' }, { name: 'sessionGoogleAdsCampaignName' }],
        metrics: [{ name: 'advertiserAdCost' }],
        dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
    });
    return (res.rows || []).map((r) => ({
        id: String(r.dimensionValues[0].value),
        name: r.dimensionValues[1].value && r.dimensionValues[1].value !== '(not set)' ? r.dimensionValues[1].value : `Campaign ${r.dimensionValues[0].value}`,
        status: 'unknown', spent180: r2(num(r.metricValues[0].value)),
    })).sort((a, b) => b.spent180 - a.spent180);
}

/** TikTok campaigns (running first) */
async function tiktokCampaigns() {
    const t = bdToday();
    const { campaigns } = await tiktokAds.campaigns(addDays(t, -29), t);
    return campaigns.filter((c) => c.status !== 'ended' || c.spend > 0).map((c) => ({ id: c.id, name: c.name, status: c.status, start: c.start || null, spent30: c.spend }))
        .sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || (b.spent30 || 0) - (a.spent30 || 0));
}

module.exports = {
    ACCOUNT, LABEL, SHORT, COVERED_BY, AD_HEAD, getRate, setRate, rateHistory, rateOn, removeRate, rangeRate, ensureSynced, syncStatus, coverage, coveredOn,
    productSpend, manualDaily, accountDaily, postAdExpenses, repostAll, isAutoVoucher, metaCampaigns, googleCampaigns, tiktokCampaigns,
    _test: { convert, store, eachDay },
};
