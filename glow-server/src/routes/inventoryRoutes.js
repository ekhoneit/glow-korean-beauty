const express = require('express');
const router = express.Router();
const c = require('../controllers/inventoryController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const prisma = require('../utils/db');

// Stock, cost and supplier money: signed-in admin-panel users only
const requireAdminUser = async (req, res, next) => {
    try {
        const email = String(req.user?.email || '').toLowerCase();
        const admin = await prisma.adminUser.findFirst({
            where: { OR: [{ authId: req.user?.id || '__none__' }, ...(email ? [{ email: { equals: email, mode: 'insensitive' } }] : [])] },
            select: { id: true },
        });
        if (!admin) return res.status(403).json({ success: false, message: 'Admin access required' });
        next();
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
router.use(authMiddleware, requireAdminUser);

// Dashboard, ledger, product picker
router.get('/dashboard', c.getDashboard);
router.get('/ledger', c.getLedger);
router.get('/ledger-health', c.getLedgerHealth);
router.post('/ledger-reconcile', c.reconcileLedger);
router.get('/stock-units', c.searchStockUnits);

// Suppliers
router.get('/suppliers', c.listSuppliers);
router.post('/suppliers', c.createSupplier);
router.put('/suppliers/:id', c.updateSupplier);
router.delete('/suppliers/:id', c.deleteSupplier);
router.get('/suppliers/:id/statement', c.getSupplierStatement);

// Purchases
router.get('/purchases', c.listPurchases);
router.post('/purchases', c.createPurchase);
router.get('/purchases/:id', c.getPurchase);
router.patch('/purchases/:id', c.updatePurchaseInfo);
router.post('/purchases/:id/receive', c.receivePurchase);
router.post('/purchases/:id/cancel', c.cancelPurchase);
router.delete('/purchases/:id', c.deletePurchase);

// Supplier payments
router.get('/supplier-payments', c.listPayments);
router.post('/supplier-payments', c.createPayment);
router.delete('/supplier-payments/:id', c.deletePayment);

// Purchase returns
router.get('/purchase-returns', c.listReturns);
router.post('/purchase-returns', c.createReturn);
router.delete('/purchase-returns/:id', c.deleteReturn);

// Stock adjustments + loss report
router.get('/adjustments', c.listAdjustments);
router.post('/adjustments', c.createAdjustment);
router.delete('/adjustments/:id', c.deleteAdjustment);
router.get('/loss-report', c.getLossReport);

module.exports = router;
