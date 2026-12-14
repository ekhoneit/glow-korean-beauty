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
const { requireTrackingAdmin } = require('../middlewares/requireTrackingAdmin');

// GA connection settings: admin users with Pixel, GTM & GA access (cms.update) only
const manage = [authMiddleware, requireTrackingAdmin];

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