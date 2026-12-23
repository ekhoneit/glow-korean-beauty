const express = require('express');
const router = express.Router();
const {
    getAllOrder,
    getOrderById,
    updateOrder,
    deleteOrder,
    bulkDeleteOrders,
    updateOrderCustomer,
    createOrder,
    getOrdersWithoutInvoice,
    trackOrderStatus,
    recordAbandonedOrder,
    addOrderItems,
    updateOrderAdvance
} = require('../controllers/onlineOrderController');
const { authMiddleware } = require("../middlewares/authMiddleware");
const { requirePanelPermission } = require("../middlewares/permissionMiddleware");


router.get('/track-status/:orderNumber', trackOrderStatus);
router.post('/abandoned', recordAbandonedOrder);

router.get('/without-invoice', authMiddleware, getOrdersWithoutInvoice);
router.post('/', createOrder);
// checkout: current server price of each cart line
router.post('/quote', async (req, res) => {
    try {
        const items = await require('../services/orderPricing').quote(req.body?.items);
        res.json({ success: true, items });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});
// delete several orders at once (selected on the Online Orders page)
router.post('/bulk-delete', authMiddleware, requirePanelPermission('order.delete'), bulkDeleteOrders);
router.get('/', authMiddleware, getAllOrder);
router.get('/:id', authMiddleware, getOrderById);
router.patch('/:id', authMiddleware, updateOrder);
router.post('/:id/add-items', authMiddleware, addOrderItems);
router.patch('/:id/advance', authMiddleware, updateOrderAdvance);
// fix the name / mobile / delivery address of one order (Manage Order box)
router.patch('/:id/customer', authMiddleware, requirePanelPermission('order.update'), updateOrderCustomer);
router.delete('/:id', authMiddleware, requirePanelPermission('order.delete'), deleteOrder);

module.exports = router;