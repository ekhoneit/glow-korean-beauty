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
    saveFraudSetting,
    testFraudSetting,
    deleteFraudSetting,
    handleWebhook,
    markProductDelivered,
    markReturnReceived,
    updateShipmentSettlement
} = require('../controllers/shipmentController');
const { authMiddleware } = require('../middlewares/authMiddleware');

// Public Webhook callback endpoint for courier push updates
router.post('/webhook', handleWebhook);

// Admin-protected shipment routes
router.post('/create', authMiddleware, createShipment);
router.post('/sync/:id', authMiddleware, syncShipmentStatus);
router.post('/bulk-sync', authMiddleware, bulkSyncStatus);
router.post('/deliver/:id', authMiddleware, markProductDelivered);
router.post('/return-received/:id', authMiddleware, markReturnReceived);
router.post('/settlement/:id', authMiddleware, updateShipmentSettlement);
router.get('/orders', authMiddleware, getShipmentOrders);
router.get('/balance', authMiddleware, getCourierBalance);
router.post('/fraud-check/cached', authMiddleware, getCachedFraudChecks);
router.get('/fraud-check/:phone', authMiddleware, checkFraud);
router.post('/fraud-reports', authMiddleware, createFraudReport);
router.delete('/fraud-reports/:id', authMiddleware, deleteFraudReport);
router.get('/fraud-settings', authMiddleware, getFraudSettings);
router.put('/fraud-settings/:courier', authMiddleware, saveFraudSetting);
router.post('/fraud-settings/:courier/test', authMiddleware, testFraudSetting);
router.delete('/fraud-settings/:courier', authMiddleware, deleteFraudSetting);
router.get('/', authMiddleware, getAllShipments);

module.exports = router;

