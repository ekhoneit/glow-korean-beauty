// src/controllers/analyticsController.js
const analyticsService = require('../services/googleAnalyticsService');
const { successResponse, errorResponse } = require('../utils/responseHandler');

// Without a saved connection every report would quietly come back empty: say so instead
const requireConnection = async (res) => {
    if (await analyticsService.isConnected()) return true;
    res.status(200).json({ success: false, notConnected: true, message: analyticsService.NOT_CONNECTED });
    return false;
};

// ************ Get All Analytics Data ******************
const getAnalytics = async (req, res) => {
    try {
        if (!(await requireConnection(res))) return;
        const { startDate = '7daysAgo', endDate = 'today' } = req.query;
        const dateRange = { startDate, endDate };

        const [
            analytics,
            timeSeries,
            realtime,
            countries,
            traffic,
            events,
            platforms,
            pages,
        ] = await Promise.all([
            analyticsService.getAnalyticsData(dateRange),
            analyticsService.getTimeSeriesData(dateRange),
            analyticsService.getActiveUsersPerMinute(),
            analyticsService.getVisitorsByCountry(dateRange),
            analyticsService.getTrafficSources(dateRange),
            analyticsService.getEventsByName(dateRange),
            analyticsService.getEventsByPlatform(dateRange),
            analyticsService.getTopPages(dateRange),
        ]);

        const responseData = {
            totalVisitors: analytics?.activeUsers || 0,
            totalPageViews: analytics?.totalPageViews || 0,
            bounceRate: analytics?.bounceRate || 0,
            avgSessionDuration: analytics?.avgSessionDuration || 0,
            activeUsers: analytics?.activeUsers || 0,
            eventCount: analytics?.eventCount || 0,
            keyEvents: analytics?.keyEvents || 0,
            newUsers: analytics?.newUsers || 0,
            pageViewsOverTime: timeSeries || [],
            activeUsersPerMinute: realtime || [],
            visitorsByCountry: countries || [],
            trafficSources: traffic || [],
            eventsByName: events || [],
            eventsByPlatform: platforms || [],
            topPages: pages || [],
        };

        return successResponse(res, 'Analytics data fetched successfully', responseData);
    } catch (error) {
        console.error('Analytics API Error:', error);
        return errorResponse(res, error.message || 'Failed to fetch analytics data', 500);
    }
};

// ************ Get Realtime Analytics Data ******************
const getRealtimeAnalytics = async (req, res) => {
    try {
        if (!(await requireConnection(res))) return;
        const [realtime, analytics] = await Promise.all([
            analyticsService.getActiveUsersPerMinute(),
            analyticsService.getAnalyticsData({ startDate: 'today', endDate: 'today' }),
        ]);

        const responseData = {
            activeUsers: analytics?.activeUsers || 0,
            activeUsersPerMinute: realtime || [],
            eventCount: analytics?.eventCount || 0,
            timestamp: new Date().toISOString(),
        };

        return successResponse(res, 'Realtime data fetched successfully', responseData);
    } catch (error) {
        console.error('Realtime API Error:', error);
        return errorResponse(res, error.message || 'Failed to fetch realtime data', 500);
    }
};

// ************ Get Specific Metric Data ******************
const getMetricData = async (req, res) => {
    try {
        if (!(await requireConnection(res))) return;
        const { metric } = req.query;
        const { startDate = '7daysAgo', endDate = 'today' } = req.query;
        const dateRange = { startDate, endDate };

        let data = {};
        let metricName = '';

        switch (metric) {
            case 'countries':
                data = await analyticsService.getVisitorsByCountry(dateRange);
                metricName = 'visitorsByCountry';
                break;
            case 'traffic':
                data = await analyticsService.getTrafficSources(dateRange);
                metricName = 'trafficSources';
                break;
            case 'events':
                data = await analyticsService.getEventsByName(dateRange);
                metricName = 'eventsByName';
                break;
            case 'pages':
                data = await analyticsService.getTopPages(dateRange);
                metricName = 'topPages';
                break;
            default:
                return errorResponse(res, 'Invalid metric parameter. Available: countries, traffic, events, pages', 400);
        }

        const responseData = {
            [metricName]: data || [],
            timestamp: new Date().toISOString(),
            dateRange,
        };

        return successResponse(res, `${metric} data fetched successfully`, responseData);
    } catch (error) {
        console.error('Metrics API Error:', error);
        return errorResponse(res, error.message || 'Failed to fetch metrics data', 500);
    }
};

// ---- connection settings (admin panel)
const gaConfig = require('../services/gaConfig');
const fail = (res, e) => res.status(e.status || 500).json({ success: false, message: e.message });

const getGaSettings = async (req, res) => {
    try { return res.json({ success: true, data: await gaConfig.view() }); } catch (e) { return fail(res, e); }
};
const saveGaSettings = async (req, res) => {
    try { return res.json({ success: true, message: 'Google Analytics connection saved', data: await gaConfig.save(req.body) }); } catch (e) { return fail(res, e); }
};
const deleteGaSettings = async (req, res) => {
    try { await gaConfig.remove(); return res.json({ success: true, message: 'Google Analytics disconnected' }); } catch (e) { return fail(res, e); }
};
const revealGaKey = async (req, res) => {
    try { return res.json({ success: true, data: { value: await gaConfig.revealKey() } }); } catch (e) { return fail(res, e); }
};
const testGaSettings = async (req, res) => {
    try {
        const result = await analyticsService.testConnection();
        await gaConfig.recordTest(true);
        return res.json({ success: true, message: `Connected — ${result.activeUsers7d} users in the last 7 days`, data: { ...result, settings: await gaConfig.view() } });
    } catch (e) {
        if (!e.notConnected) await gaConfig.recordTest(false, e.details || e.message);
        return res.status(400).json({ success: false, message: e.details || e.message, data: { settings: await gaConfig.view().catch(() => null) } });
    }
};

module.exports = {
    getGaSettings,
    saveGaSettings,
    deleteGaSettings,
    revealGaKey,
    testGaSettings,
    getAnalytics,
    getRealtimeAnalytics,
    getMetricData,
};