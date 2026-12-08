const express = require('express');
const router = express.Router();
const {
    getAllOrder,
    getOrderById,
    updateOrder,
    deleteOrder,
    createOrder,
    getOrdersWithoutInvoice,
    trackOrderStatus,
    recordAbandonedOrder,
    addOrderItems,
    updateOrderAdvance
} = require('../controllers/onlineOrderController');
const { authMiddleware } = require("../middlewares/authMiddleware");


router.get('/track-status/:orderNumber', trackOrderStatus);
router.post('/abandoned', recordAbandonedOrder);

router.get('/without-invoice', authMiddleware, getOrdersWithoutInvoice);
router.post('/', createOrder);
router.get('/', authMiddleware, getAllOrder);
router.get('/:id', authMiddleware, getOrderById);
router.patch('/:id', authMiddleware, updateOrder);
router.post('/:id/add-items', authMiddleware, addOrderItems);
router.patch('/:id/advance', authMiddleware, updateOrderAdvance);
router.delete('/:id', authMiddleware, deleteOrder);

module.exports = router;