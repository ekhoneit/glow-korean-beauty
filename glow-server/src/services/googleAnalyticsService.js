// src/services/googleAnalyticsService.js
const { BetaAnalyticsDataClient } = require('@google-analytics/data');

const gaConfig = require('./gaConfig');

// The connection comes from the admin panel (Pixel & GTM page), never from env.
// A client is built only when all three values are saved: google-gax raises an unhandled
// rejection on a half-configured client that would crash the whole server.
const NOT_CONNECTED = 'Google Analytics is not connected. Add the Property ID, service account email and private key in Analytics → Pixel, GTM & GA.';
let cached = { fp: null, client: null };

async function connection() {
    const cfg = await gaConfig.get();
    if (!cfg) throw Object.assign(new Error(NOT_CONNECTED), { status: 400, notConnected: true });
    const fp = `${cfg.propertyId}|${cfg.clientEmail}|${cfg.privateKey}`;
    if (cached.fp !== fp) {
        cached = { fp, client: new BetaAnalyticsDataClient({ credentials: { client_email: cfg.clientEmail, private_key: cfg.privateKey } }) };
    }
    return { client: cached.client, property: `properties/${cfg.propertyId}` };
}

// Same calls as the GA client; the property always comes from the saved connection
const analyticsDataClient = {
    runReport: async (req) => { const c = await connection(); return c.client.runReport({ ...req, property: c.property }); },
    runRealtimeReport: async (req) => { const c = await connection(); return c.client.runRealtimeReport({ ...req, property: c.property }); },
};
const propertyId = ''; // replaced per call above

/** Is a connection saved? */
const isConnected = async () => Boolean(await gaConfig.get());

/** One small report to prove the saved values work (throws the GA error when they do not) */
const testConnection = async () => {
    const [response] = await analyticsDataClient.runReport({
        dateRanges: [{ startDate: '7daysAgo', endDate: 'today' }],
        metrics: [{ name: 'activeUsers' }],
    });
    return { activeUsers7d: parseInt(response?.rows?.[0]?.metricValues?.[0]?.value || '0') };
};

// 1. Basic Analytics Data
const getAnalyticsData = async (dateRange) => {
    try {
        const [response] = await analyticsDataClient.runReport({
            property: `properties/${propertyId}`,
            dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
            metrics: [
                { name: 'activeUsers' },
                { name: 'screenPageViews' },
                { name: 'bounceRate' },
                { name: 'averageSessionDuration' },
                { name: 'eventCount' },
                { name: 'keyEvents' },
                { name: 'newUsers' },
            ],
        });

        const row = response?.rows?.[0];
        return {
            activeUsers: parseInt(row?.metricValues?.[0]?.value || '0'),
            totalPageViews: parseInt(row?.metricValues?.[1]?.value || '0'),
            bounceRate: parseFloat(row?.metricValues?.[2]?.value || '0'),
            avgSessionDuration: parseFloat(row?.metricValues?.[3]?.value || '0'),
            eventCount: parseInt(row?.metricValues?.[4]?.value || '0'),
            keyEvents: parseInt(row?.metricValues?.[5]?.value || '0'),
            newUsers: parseInt(row?.metricValues?.[6]?.value || '0'),
        };
    } catch (error) {
        console.error('Error fetching analytics data:', error);
        return null;
    }
};

// 2. Time Series Data
const getTimeSeriesData = async (dateRange) => {
    try {
        const [response] = await analyticsDataClient.runReport({
            property: `properties/${propertyId}`,
            dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
            dimensions: [{ name: 'date' }],
            metrics: [
                { name: 'activeUsers' },
                { name: 'screenPageViews' },
            ],
        });

        return response?.rows?.map((row) => ({
            date: row.dimensionValues?.[0]?.value || '',
            visitors: parseInt(row.metricValues?.[0]?.value || '0'),
            pageViews: parseInt(row.metricValues?.[1]?.value || '0'),
        })) || [];
    } catch (error) {
        console.error('Error fetching time series data:', error);
        return [];
    }
};

// 3. Active Users Per Minute (Realtime)
const getActiveUsersPerMinute = async () => {
    try {
        const [response] = await analyticsDataClient.runRealtimeReport({
            property: `properties/${propertyId}`,
            metrics: [{ name: 'activeUsers' }],
            dimensions: [{ name: 'minutesAgo' }],
            limit: 10,
        });

        return response?.rows?.map((row) => ({
            time: `${row.dimensionValues?.[0]?.value || '0'}m ago`,
            users: parseInt(row.metricValues?.[0]?.value || '0'),
        })).reverse() || [];
    } catch (error) {
        console.error('Error fetching realtime data:', error);
        return [];
    }
};

// 4. Visitors by Country
const getVisitorsByCountry = async (dateRange) => {
    try {
        const [response] = await analyticsDataClient.runReport({
            property: `properties/${propertyId}`,
            dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
            dimensions: [{ name: 'country' }],
            metrics: [{ name: 'activeUsers' }],
            orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
            limit: 10,
        });

        return response?.rows?.map((row) => ({
            country: row.dimensionValues?.[0]?.value || 'Unknown',
            visitors: parseInt(row.metricValues?.[0]?.value || '0'),
        })) || [];
    } catch (error) {
        console.error('Error fetching country data:', error);
        return [];
    }
};

// 5. Traffic Sources
const getTrafficSources = async (dateRange) => {
    try {
        const [response] = await analyticsDataClient.runReport({
            property: `properties/${propertyId}`,
            dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
            dimensions: [{ name: 'sessionSourceMedium' }],
            metrics: [
                { name: 'activeUsers' },
                { name: 'sessions' },
            ],
            orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
            limit: 10,
        });

        return response?.rows?.map((row) => ({
            source: row.dimensionValues?.[0]?.value || 'Direct',
            visitors: parseInt(row.metricValues?.[0]?.value || '0'),
            sessions: parseInt(row.metricValues?.[1]?.value || '0'),
        })) || [];
    } catch (error) {
        console.error('Error fetching traffic sources:', error);
        return [];
    }
};

// 6. Events by Name
const getEventsByName = async (dateRange) => {
    try {
        const [response] = await analyticsDataClient.runReport({
            property: `properties/${propertyId}`,
            dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
            dimensions: [{ name: 'eventName' }],
            metrics: [{ name: 'eventCount' }],
            orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
            limit: 10,
        });

        return response?.rows?.map((row) => ({
            eventName: row.dimensionValues?.[0]?.value || 'Unknown',
            eventCount: parseInt(row.metricValues?.[0]?.value || '0'),
        })) || [];
    } catch (error) {
        console.error('Error fetching events:', error);
        return [];
    }
};

// 7. Events by Platform
const getEventsByPlatform = async (dateRange) => {
    try {
        const [response] = await analyticsDataClient.runReport({
            property: `properties/${propertyId}`,
            dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
            dimensions: [{ name: 'platform' }],
            metrics: [{ name: 'eventCount' }],
        });

        return response?.rows?.map((row) => ({
            platform: row.dimensionValues?.[0]?.value || 'Unknown',
            eventCount: parseInt(row.metricValues?.[0]?.value || '0'),
        })) || [];
    } catch (error) {
        console.error('Error fetching platform events:', error);
        return [];
    }
};

// 8. Top Pages
const getTopPages = async (dateRange) => {
    try {
        const [response] = await analyticsDataClient.runReport({
            property: `properties/${propertyId}`,
            dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
            dimensions: [{ name: 'pageTitle' }],
            metrics: [
                { name: 'screenPageViews' },
                { name: 'averageSessionDuration' },
                { name: 'bounceRate' },
            ],
            orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
            limit: 10,
        });

        return response?.rows?.map((row) => ({
            page: row.dimensionValues?.[0]?.value || 'Home',
            pageViews: parseInt(row.metricValues?.[0]?.value || '0'),
            avgTimeOnPage: parseFloat(row.metricValues?.[1]?.value || '0'),
            bounceRate: parseFloat(row.metricValues?.[2]?.value || '0') * 100,
        })) || [];
    } catch (error) {
        console.error('Error fetching top pages:', error);
        return [];
    }
};

module.exports = {
    NOT_CONNECTED,
    analyticsDataClient,
    isConnected,
    testConnection,
    getAnalyticsData,
    getTimeSeriesData,
    getActiveUsersPerMinute,
    getVisitorsByCountry,
    getTrafficSources,
    getEventsByName,
    getEventsByPlatform,
    getTopPages,
};