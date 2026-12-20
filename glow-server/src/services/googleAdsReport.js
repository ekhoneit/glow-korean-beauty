/**
 * Google Ads (Search, YouTube, Display, Performance Max) as GA4 sees it.
 *
 * Uses the Google Analytics connection saved in the admin panel. GA4 shows Google Ads cost, clicks
 * and impressions only when the Google Ads account is linked to the GA4 property
 * (GA4 Admin -> Product links -> Google Ads links). Read live for any period, nothing is stored.
 *
 * GA4 does not carry a campaign's on/off status, budget or start date: those need the Google Ads API.
 */
const { analyticsDataClient } = require('./googleAnalyticsService');

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toDate = (s) => new Date(`${s}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const bdToday = () => fmt(new Date(Date.now() + 6 * 3600000));
const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};
const round = (n, d = 2) => Math.round((Number(n) || 0) * 10 ** d) / 10 ** d;
const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

const NOT_SET = (v) => !v || v === '(not set)' || v === '(none)';

// GA4 network names → simple labels
const NETWORK = {
    'Google search': 'Google Search',
    'Search partners': 'Search partners',
    'Google Display Network': 'Display (websites & apps)',
    'Youtube Search': 'YouTube',
    'Youtube Videos': 'YouTube',
    'Cross-network': 'Performance Max / multi-network',
    'Social': 'Social',
    '(universal campaign)': 'App campaigns',
};

function resolveRange(start, end) {
    const today = bdToday();
    let until = ISO.test(String(end || '')) ? end : today;
    if (until > today) until = today;
    const lifetime = !ISO.test(String(start || ''));
    // GA4 API accepts dates back to 2015; history exists only from the Google Ads link date
    const since = lifetime ? '2015-08-14' : start;
    if (since > until) throw httpError('The start date is after the end date');
    const days = Math.round((toDate(until) - toDate(since)) / 86400000) + 1;
    return { since, until, days, lifetime };
}

const COST = [{ name: 'advertiserAdCost' }, { name: 'advertiserAdClicks' }, { name: 'advertiserAdImpressions' }];
const notSetFilter = (field) => ({
    notExpression: { filter: { fieldName: field, stringFilter: { matchType: 'EXACT', value: '(not set)' } } },
});

async function run(req) {
    const [res] = await analyticsDataClient.runReport({ limit: 10000, ...req });
    return res;
}

function gaError(e) {
    const msg = String(e?.details || e?.message || e);
    if (e?.notConnected) return e;
    if (/PERMISSION_DENIED/i.test(msg)) return httpError('The Google Analytics service account cannot read this property. Add it as a Viewer in GA4 → Admin → Property access management.');
    if (/incompatible|INVALID_ARGUMENT/i.test(msg)) return httpError(`Google Analytics refused this report: ${msg.slice(0, 200)}`);
    if (/RESOURCE_EXHAUSTED|quota/i.test(msg)) return httpError('Google Analytics daily quota is used up for now. Try again later.');
    return httpError(msg.slice(0, 300) || 'Google Analytics error', 502);
}

const cache = new Map();
async function cached(key, ttl, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = await fn();
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return value;
}

const finish = (m) => ({
    ...m,
    cost: round(m.cost),
    revenue: round(m.revenue),
    ctr: m.impressions ? round((m.clicks / m.impressions) * 100) : 0,
    cpc: m.clicks ? round(m.cost / m.clicks) : 0,
    cpm: m.impressions ? round((m.cost / m.impressions) * 1000) : 0,
    roas: m.cost ? round(m.revenue / m.cost) : 0,
    costPerPurchase: m.purchases ? round(m.cost / m.purchases) : 0,
});
const empty = () => ({ cost: 0, clicks: 0, impressions: 0, sessions: 0, purchases: 0, revenue: 0, keyEvents: 0 });

async function totalsFor(range) {
    const res = await run({
        dateRanges: [{ startDate: range.since, endDate: range.until }],
        dimensions: [{ name: 'sessionGoogleAdsCampaignId' }],
        metrics: COST,
        dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
    });
    const t = empty();
    for (const r of res.rows || []) {
        t.cost += num(r.metricValues[0].value);
        t.clicks += num(r.metricValues[1].value);
        t.impressions += num(r.metricValues[2].value);
    }
    return { t, currency: res.metadata?.currencyCode || '' };
}

async function overview({ start, end } = {}) {
    const range = resolveRange(start, end);
    const prev = range.lifetime ? null : (() => {
        const until = fmt(addDays(toDate(range.since), -1));
        return { since: fmt(addDays(toDate(until), -(range.days - 1))), until, days: range.days };
    })();
    const ttl = range.until >= bdToday() ? 10 * 60 * 1000 : 60 * 60 * 1000;
    const dr = [{ startDate: range.since, endDate: range.until }];

    try {
        return await cached(`g|${range.since}|${range.until}`, ttl, async () => {
            const [camp, net, daily, results, previous] = await Promise.all([
                run({
                    dateRanges: dr,
                    dimensions: [{ name: 'sessionGoogleAdsCampaignId' }, { name: 'sessionGoogleAdsCampaignName' }, { name: 'sessionGoogleAdsCampaignType' }],
                    metrics: COST,
                    dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
                }),
                run({
                    dateRanges: dr,
                    dimensions: [{ name: 'sessionGoogleAdsAdNetworkType' }],
                    metrics: COST,
                    dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
                }),
                run({
                    dateRanges: dr,
                    dimensions: [{ name: 'date' }],
                    metrics: COST,
                    dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
                }),
                // visits and sales from those campaigns (a separate report: GA4 keeps cost and site metrics apart)
                run({
                    dateRanges: dr,
                    dimensions: [{ name: 'sessionGoogleAdsCampaignId' }],
                    metrics: [{ name: 'sessions' }, { name: 'transactions' }, { name: 'purchaseRevenue' }, { name: 'keyEvents' }],
                    dimensionFilter: notSetFilter('sessionGoogleAdsCampaignId'),
                }).catch((e) => ({ error: gaError(e).message })),
                prev ? totalsFor(prev).catch(() => null) : Promise.resolve(null),
            ]);

            const currency = camp.metadata?.currencyCode || '';
            const site = new Map();
            for (const r of results.rows || []) {
                site.set(r.dimensionValues[0].value, {
                    sessions: num(r.metricValues[0].value),
                    purchases: num(r.metricValues[1].value),
                    revenue: num(r.metricValues[2].value),
                    keyEvents: num(r.metricValues[3].value),
                });
            }

            const campaigns = (camp.rows || []).map((r) => {
                const id = r.dimensionValues[0].value;
                const s = site.get(id) || {};
                return finish({
                    id,
                    name: NOT_SET(r.dimensionValues[1].value) ? `Campaign ${id}` : r.dimensionValues[1].value,
                    type: NOT_SET(r.dimensionValues[2].value) ? '—' : r.dimensionValues[2].value,
                    cost: num(r.metricValues[0].value),
                    clicks: num(r.metricValues[1].value),
                    impressions: num(r.metricValues[2].value),
                    sessions: s.sessions || 0,
                    purchases: s.purchases || 0,
                    revenue: s.revenue || 0,
                    keyEvents: s.keyEvents || 0,
                });
            }).sort((a, b) => b.cost - a.cost || b.sessions - a.sessions);

            const totals = finish(campaigns.reduce((t, c) => {
                for (const k of Object.keys(empty())) t[k] += c[k];
                return t;
            }, empty()));

            const networksMap = new Map();
            for (const r of net.rows || []) {
                const label = NETWORK[r.dimensionValues[0].value] || r.dimensionValues[0].value || 'Other';
                const m = networksMap.get(label) || { name: label, cost: 0, clicks: 0, impressions: 0 };
                m.cost += num(r.metricValues[0].value);
                m.clicks += num(r.metricValues[1].value);
                m.impressions += num(r.metricValues[2].value);
                networksMap.set(label, m);
            }
            const networks = [...networksMap.values()].map((n) => ({ ...n, cost: round(n.cost) })).filter((n) => n.cost || n.clicks || n.impressions).sort((a, b) => b.cost - a.cost);

            const byDay = new Map((daily.rows || []).map((r) => {
                const v = r.dimensionValues[0].value;
                return [`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, { cost: num(r.metricValues[0].value), clicks: num(r.metricValues[1].value) }];
            }));
            const days = [...byDay.keys()].sort();
            const first = range.lifetime ? days[0] || range.until : range.since;
            const series = [];
            for (let d = toDate(first); fmt(d) <= range.until; d = addDays(d, 1)) {
                const x = byDay.get(fmt(d)) || { cost: 0, clicks: 0 };
                series.push({ date: fmt(d), cost: round(x.cost), clicks: x.clicks });
            }

            return {
                range,
                previousRange: prev,
                currency,
                linked: campaigns.length > 0 || totals.cost > 0,
                totals,
                previous: previous ? finish({ ...empty(), ...previous.t }) : null,
                networks,
                campaigns,
                daily: series,
                siteError: results.error || null,
                fetchedAt: new Date().toISOString(),
            };
        });
    } catch (e) {
        throw gaError(e);
    }
}

module.exports = { overview, _internal: { resolveRange, NETWORK }, raw: { run, gaError, notSetFilter } };
