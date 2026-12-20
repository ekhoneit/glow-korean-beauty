const express = require('express');
const router = express.Router();
const {
    createShipment,
    syncShipmentStatus,
    bulkSyncStatus,
    getAllShipments,
    getShipmentOrders,
    getCourierBalance,
    checkFraud,
    getCachedFraudChecks,
    createFraudReport,
    deleteFraudReport,
    getFraudSettings,
    getCourierStatus,
    getCourierSettings,
    revealCourierSecret,
    saveCourierSetting,
    testCourierSetting,
    deleteCourierSetting,
    handleWebhook,
    markProductDelivered,
    markReturnReceived,
    updateShipmentSettlement,
    saveReturnedItems,
    getPartialPending
} = require('../controllers/shipmentController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { hasAnyPermission } = require('../middlewares/permissionMiddleware');
const courierSetup = hasAnyPermission('courier.setup');

// Public Webhook callback endpoint for courier push updates
router.post('/webhook', handleWebhook);

// Admin-protected shipment routes
router.post('/create', authMiddleware, createShipment);
router.post('/sync/:id', authMiddleware, syncShipmentStatus);
router.post('/bulk-sync', authMiddleware, bulkSyncStatus);
router.post('/deliver/:id', authMiddleware, markProductDelivered);
router.post('/return-received/:id', authMiddleware, markReturnReceived);
router.post('/settlement/:id', authMiddleware, updateShipmentSettlement);
router.post('/settlement/:id/returned-items', authMiddleware, saveReturnedItems);
router.get('/partial-pending', authMiddleware, getPartialPending);
router.get('/orders', authMiddleware, getShipmentOrders);
router.get('/balance', authMiddleware, getCourierBalance);
router.post('/fraud-check/cached', authMiddleware, getCachedFraudChecks);
router.get('/fraud-check/:phone', authMiddleware, checkFraud);
router.post('/fraud-reports', authMiddleware, createFraudReport);
router.delete('/fraud-reports/:id', authMiddleware, deleteFraudReport);
router.get('/fraud-settings', authMiddleware, getFraudSettings);
router.get('/courier-status', authMiddleware, getCourierStatus);
router.get('/courier-settings', authMiddleware, courierSetup, getCourierSettings);
router.put('/courier-settings/:courier', authMiddleware, courierSetup, saveCourierSetting);
router.get('/courier-settings/:courier/reveal/:field', authMiddleware, courierSetup, revealCourierSecret);
router.post('/courier-settings/:courier/test', authMiddleware, courierSetup, testCourierSetting);
router.delete('/courier-settings/:courier', authMiddleware, courierSetup, deleteCourierSetting);
router.get('/', authMiddleware, getAllShipments);

module.exports = router;

