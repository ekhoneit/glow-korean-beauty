// src/routes/analyticsRoutes.js
const express = require('express');
const router = express.Router();
const {
    getAnalytics,
    getRealtimeAnalytics,
    getMetricData,
    getGaSettings,
    saveGaSettings,
    deleteGaSettings,
    revealGaKey,
    testGaSettings,
} = require('../controllers/analyticsController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const prisma = require('../utils/db');

// GA connection settings: admin users with Pixel & GTM access (cms.update) only
const canManageTracking = async (req, res, next) => {
    try {
        const admin = await prisma.adminUser.findFirst({
            where: { authId: req.user?.id || '__none__' },
            select: { role: { select: { permissions: { select: { permission: { select: { slug: true } } } } } } },
        });
        if (!admin) return res.status(403).json({ success: false, message: 'Admin access required' });
        const has = (admin.role?.permissions || []).some((p) => p.permission.slug === 'cms.update');
        if (!has) return res.status(403).json({ success: false, message: 'Permission denied' });
        next();
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
const manage = [authMiddleware, canManageTracking];

router.get('/settings', manage, getGaSettings);
router.put('/settings', manage, saveGaSettings);
router.delete('/settings', manage, deleteGaSettings);
router.get('/settings/reveal', manage, revealGaKey);
router.post('/settings/test', manage, testGaSettings);

// Public routes (যদি authentication প্রয়োজন না হয়)
router.get('/', getAnalytics);
router.get('/realtime', getRealtimeAnalytics);
router.get('/metrics', getMetricData);

// Protected routes (যদি authentication প্রয়োজন হয়)
// router.get('/', authMiddleware, getAnalytics);
// router.get('/realtime', authMiddleware, getRealtimeAnalytics);
// router.get('/metrics', authMiddleware, getMetricData);

module.exports = router;