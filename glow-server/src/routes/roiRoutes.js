// ROI dashboard: /api/roi
const express = require('express');
const { authMiddleware } = require('../middlewares/authMiddleware');
const prisma = require('../utils/db');
const roi = require('../services/roi');

const router = express.Router();
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const DAY = 86400000;

const anyOf = (...slugs) => async (req, res, next) => {
    try {
        const admin = await prisma.adminUser.findFirst({
            where: { authId: req.user?.id || '__none__' },
            select: { role: { select: { permissions: { select: { permission: { select: { slug: true } } } } } } },
        });
        if (!admin) return res.status(403).json({ success: false, message: 'Admin access required' });
        const has = new Set((admin.role?.permissions || []).map((p) => p.permission.slug));
        if (!slugs.some((s) => has.has(s))) return res.status(403).json({ success: false, message: 'Permission denied' });
        next();
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

function rangeOf(q) {
    const today = bdToday();
    const end = ISO.test(q.end || '') ? q.end : today;
    const start = ISO.test(q.start || '') ? q.start : end;
    if (start > end) throw Object.assign(new Error('The start date is after the end date'), { status: 400 });
    if ((new Date(end) - new Date(start)) / DAY > 366) throw Object.assign(new Error('Choose at most one year'), { status: 400 });
    return { start, end };
}
const send = (fn) => async (req, res) => {
    try {
        res.json({ success: true, data: await fn(req) });
    } catch (err) {
        if (!err.status) console.error('[roi]', err);
        res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Could not load the ROI numbers' });
    }
};
const who = (req) => req.user?.name || req.user?.email || null;

router.use(authMiddleware);
const view = anyOf('roi.view');
const manage = anyOf('roi.settings');

router.get('/summary', view, send((req) => { const r = rangeOf(req.query); return roi.summary(r.start, r.end); }));
router.get('/month', view, send((req) => roi.month(String(req.query.month || ''))));
router.get('/budget', view, send((req) => { const r = rangeOf(req.query); return roi.budget(r.start, r.end); }));
router.get('/product/:id', view, send((req) => { const r = rangeOf(req.query); return roi.product(req.params.id, r.start, r.end); }));
router.get('/settings', view, send(async () => ({ settings: await roi.settings(), targets: await roi.targets() })));
router.put('/settings', manage, send((req) => roi.saveSettings(req.body || {}, who(req))));
router.put('/targets/:month', manage, send((req) => roi.setTarget(req.params.month, req.body?.amount, who(req))));

module.exports = router;
