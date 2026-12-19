// Meta Conversions API: the storefront relay (public) and the admin settings (Pixel, GTM & GA page)
const express = require('express');
const router = express.Router();
const capi = require('../services/metaCapi');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { hasAnyPermission } = require('../middlewares/permissionMiddleware');

const fail = (res, e) => res.status(e.status || 500).json({ success: false, message: e.message });
const manage = [authMiddleware, hasAnyPermission('analytics.capi_manage')];

// Storefront browser events (sent as text/plain so the browser needs no CORS preflight).
// Always 202: tracking must never show an error to a shopper.
router.post('/event', express.text({ type: 'text/plain', limit: '16kb' }), async (req, res) => {
    try {
        let body = req.body;
        if (typeof body === 'string') {
            try { body = JSON.parse(body); } catch { body = null; }
        }
        const result = await capi.relay(body, req);
        return res.status(202).json({ success: true, ...result });
    } catch (e) {
        console.error('[meta-capi] relay:', e.message);
        return res.status(202).json({ success: true, accepted: false });
    }
});

router.get('/settings', manage, async (req, res) => {
    try { return res.json({ success: true, data: await capi.view() }); } catch (e) { return fail(res, e); }
});
router.put('/settings', manage, async (req, res) => {
    try { return res.json({ success: true, message: 'Conversions API saved', data: await capi.save(req.body) }); } catch (e) { return fail(res, e); }
});
router.delete('/settings', manage, async (req, res) => {
    try { await capi.remove(); return res.json({ success: true, message: 'Conversions API disconnected' }); } catch (e) { return fail(res, e); }
});
router.get('/settings/reveal', manage, async (req, res) => {
    try { return res.json({ success: true, data: { value: await capi.revealToken() } }); } catch (e) { return fail(res, e); }
});
router.post('/settings/test', manage, async (req, res) => {
    try {
        const r = await capi.sendTest(req);
        const where = r.testEventCode ? `Events Manager → Test Events (code ${r.testEventCode})` : 'Events Manager → Overview (as a server PageView)';
        return res.json({ success: true, message: `Meta received ${r.eventsReceived} event. Check ${where}.`, data: { ...r, settings: await capi.view() } });
    } catch (e) { return fail(res, e); }
});

module.exports = router;
