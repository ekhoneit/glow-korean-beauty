const express = require('express');
const router = express.Router();
const accountingController = require('../controllers/accountingController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { hasPermission } = require('../middlewares/permissionMiddleware');
const funds = require('../controllers/fundController');
const prisma = require('../utils/db');

// Financial data: only signed-in admin-panel users (never public, never customers)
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

// Account Heads
router.get('/heads', accountingController.getAccountHeads);
router.post('/heads', accountingController.createAccountHead);
router.put('/heads/:id', accountingController.updateAccountHead);
router.delete('/heads/:id', accountingController.deleteAccountHead);
router.post('/heads/seed-defaults', accountingController.seedDefaultHeads);

// Transactions (Income & Expense)
router.get('/transactions', accountingController.getTransactions);
router.post('/transactions', accountingController.createTransaction);
router.get('/transactions/:id', accountingController.getTransactionById);
router.put('/transactions/:id', accountingController.updateTransaction);
router.delete('/transactions/:id', accountingController.deleteTransaction);

// Dashboard KPIs
router.get('/dashboard-kpis', accountingController.getDashboardKPIs);
// money held by couriers right now (live) and parcels still on the way
// return ratio day by day and product by product (saved per day in ReturnRatioDay)
router.get('/return-ratio', async (req, res) => {
    try {
        const rr = require('../services/returnRatios');
        const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
        const end = rr.ISO.test(req.query.end || '') ? req.query.end : today;
        // no start (All time): the last 400 days
        const start = rr.ISO.test(req.query.start || '') ? req.query.start : new Date(new Date(end).getTime() - 399 * 86400000).toISOString().slice(0, 10);
        if (start > end) return res.status(400).json({ success: false, message: 'Start must be before end' });
        if ((new Date(end) - new Date(start)) / 86400000 > 399) return res.status(400).json({ success: false, message: 'Choose 400 days or fewer' });
        res.json({ success: true, data: await rr.report(start, end) });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

router.get('/courier-money', async (req, res) => {
    try {
        const data = await require('../services/courier/courierMoney').courierMoney({ refresh: req.query.refresh === '1' });
        return res.json({ success: true, data });
    } catch (e) {
        console.error('courier money:', e.message);
        return res.status(500).json({ success: false, message: 'Could not read courier money' });
    }
});

// Reports
router.get('/reports/head-wise-expenses', accountingController.getHeadWiseExpenses);
router.get('/reports/sales-collection', accountingController.getSalesAndCollectionReport);
router.get('/reports/profit-and-loss', accountingController.getProfitAndLossReport);
router.get('/reports/product-wise-sales', accountingController.getProductWiseSalesReport);
router.get('/reports/date-wise', accountingController.getDateWiseReport);
router.get('/reports/courier-wise', accountingController.getCourierWiseSalesReport);
router.get('/reports/delivery-margin', require('../controllers/deliveryMarginController').getDeliveryMargin);

// Investment & Withdrawal (owner capital, money taken out) + cash statement
router.get('/funds', hasPermission('accounting.fund_view'), funds.listFunds);
router.get('/funds/statement', hasPermission('accounting.fund_view'), funds.getCashStatement);
router.post('/funds', hasPermission('accounting.fund_create'), funds.createFund);
router.post('/funds/:id/cancel', hasPermission('accounting.fund_cancel'), funds.cancelFund);

module.exports = router;
