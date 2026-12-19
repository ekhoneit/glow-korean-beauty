const express = require('express');
const { authMiddleware } = require('../middlewares/authMiddleware');
const prisma = require('../utils/db');
const m = require('../controllers/marketingController');

const router = express.Router();

// any one of the listed permissions lets the request through
const anyOf = (...slugs) => async (req, res, next) => {
    try {
        const admin = await prisma.adminUser.findFirst({
            where: { authId: req.user?.id || '__none__' },
            select: { role: { select: { permissions: { select: { permission: { select: { slug: true } } } } } } },
        });
        const has = new Set((admin?.role?.permissions || []).map((p) => p.permission.slug));
        if (!admin) return res.status(403).json({ success: false, message: 'Admin access required' });
        if (!slugs.some((s) => has.has(s))) return res.status(403).json({ success: false, message: 'Permission denied' });
        next();
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

const ENTRY = ['marketing.ad_spend_create', 'marketing.ad_spend_manage'];

router.use(authMiddleware);
router.get('/products', anyOf(...ENTRY, 'marketing.pnl_view'), m.listProducts);
router.get('/ad-spend', anyOf(...ENTRY, 'marketing.pnl_view'), m.listEntries);
router.get('/my-results', anyOf(...ENTRY, 'marketing.pnl_view'), m.getMyResults);
router.post('/ad-spend', anyOf(...ENTRY), m.createEntry);
router.put('/ad-spend/:id', anyOf(...ENTRY), m.updateEntry);
router.delete('/ad-spend/:id', anyOf(...ENTRY), m.deleteEntry);
router.get('/pnl', anyOf('marketing.pnl_view'), m.getPnl);
router.get('/confirmations', anyOf('marketing.agent_confirmations_view'), m.getConfirmations);

module.exports = router;
