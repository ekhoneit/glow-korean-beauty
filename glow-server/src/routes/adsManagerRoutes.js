// Ads Manager: Meta (Facebook / Instagram) ads read live from the Marketing API, and Google Ads
// (Search / YouTube / Display) as GA4 reports them. Read only — nothing here changes an ad.
const express = require('express');
const router = express.Router();
const metaAds = require('../services/metaAds');
const googleAds = require('../services/googleAdsReport');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { hasAnyPermission } = require('../middlewares/permissionMiddleware');

const fail = (res, e) => res.status(e.status || 500).json({ success: false, message: e.message, notConnected: Boolean(e.notConnected) || undefined });

// the dashboard: marketing.ads_manager_view (or whoever connects the account)
const canView = hasAnyPermission('marketing.ads_manager_view', 'marketing.ads_manager_connect');
const manage = [authMiddleware, hasAnyPermission('marketing.ads_manager_connect')];

// ---- Meta connection (Pixel, GTM & GA page)
router.get('/meta/settings', manage, async (req, res) => {
    try { return res.json({ success: true, data: await metaAds.view() }); } catch (e) { return fail(res, e); }
});
router.put('/meta/settings', manage, async (req, res) => {
    try {
        const r = await metaAds.save(req.body || {});
        return res.json({ success: true, message: `Connected to ad account "${r.account.name}" (${r.account.currency})`, data: r.settings });
    } catch (e) { return fail(res, e); }
});
router.delete('/meta/settings', manage, async (req, res) => {
    try { await metaAds.remove(); return res.json({ success: true, message: 'Meta Ads disconnected' }); } catch (e) { return fail(res, e); }
});
router.get('/meta/settings/reveal', manage, async (req, res) => {
    try { return res.json({ success: true, data: { value: await metaAds.revealToken() } }); } catch (e) { return fail(res, e); }
});
router.post('/meta/settings/test', manage, async (req, res) => {
    try {
        const a = await metaAds.test();
        return res.json({ success: true, message: `Working: "${a.name}" · ${a.currency} · ${a.status}`, data: { account: a, settings: await metaAds.view() } });
    } catch (e) { return fail(res, e); }
});

// ---- reports (dashboard)
router.get('/meta/overview', authMiddleware, canView, async (req, res) => {
    try {
        if (req.query.refresh === '1') metaAds.clearCache();
        return res.json({ success: true, data: await metaAds.overview({ start: req.query.start, end: req.query.end }) });
    } catch (e) { return fail(res, e); }
});
router.get('/meta/breakdown', authMiddleware, canView, async (req, res) => {
    try {
        return res.json({ success: true, data: await metaAds.breakdown({ level: req.query.level, start: req.query.start, end: req.query.end, campaignId: req.query.campaignId }) });
    } catch (e) { return fail(res, e); }
});
router.get('/google/overview', authMiddleware, canView, async (req, res) => {
    try { return res.json({ success: true, data: await googleAds.overview({ start: req.query.start, end: req.query.end }) }); } catch (e) { return fail(res, e); }
});

// ---- TikTok connection (Pixel, GTM & GA page)
const tiktokAds = require('../services/tiktokAds');
router.get('/tiktok/settings', manage, async (req, res) => {
    try { return res.json({ success: true, data: await tiktokAds.view() }); } catch (e) { return fail(res, e); }
});
router.put('/tiktok/settings', manage, async (req, res) => {
    try {
        const r = await tiktokAds.save(req.body || {});
        return res.json({ success: true, message: `Connected to TikTok advertiser "${r.account.name}" (${r.account.currency})`, data: r.settings });
    } catch (e) { return fail(res, e); }
});
router.delete('/tiktok/settings', manage, async (req, res) => {
    try { await tiktokAds.remove(); return res.json({ success: true, message: 'TikTok Ads disconnected' }); } catch (e) { return fail(res, e); }
});
router.post('/tiktok/settings/test', manage, async (req, res) => {
    try {
        const a = await tiktokAds.test();
        return res.json({ success: true, message: `Working: "${a.name}" · ${a.currency}`, data: { account: a, settings: await tiktokAds.view() } });
    } catch (e) { return fail(res, e); }
});
router.get('/tiktok/campaigns', authMiddleware, canView, async (req, res) => {
    try {
        const t = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
        const iso = /^\d{4}-\d{2}-\d{2}$/;
        const end = iso.test(req.query.end || '') ? req.query.end : t;
        const start = iso.test(req.query.start || '') ? req.query.start : end;
        return res.json({ success: true, data: await tiktokAds.campaigns(start, end) });
    } catch (e) { return fail(res, e); }
});

module.exports = router;
