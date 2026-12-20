const express = require('express');
const router = express.Router();
const {
    createDiscountCampaign,
    getAllDiscountCampaigns,
    getActiveCampaigns,
    getLiveCampaigns,
    getCampaignById,
    updateDiscountCampaign,
    deleteCampaign,
    toggleCampaignStatus,
    getCategoryDiscountProducts,
    getDiscountProductBySlug } = require("../controllers/discountController");
const { authMiddleware } = require("../middlewares/authMiddleware");
const { hasAnyPermission } = require("../middlewares/permissionMiddleware");

// public (storefront)
router.get('/live', getLiveCampaigns);
router.get('/active', getActiveCampaigns);
router.get('/discount-product/:slug', getDiscountProductBySlug);
router.get('/category/:categoryId', getCategoryDiscountProducts);

// admin
router.get('/', authMiddleware, hasAnyPermission('discount.view', 'discount.create', 'discount.update'), getAllDiscountCampaigns);
router.post('/', authMiddleware, hasAnyPermission('discount.create'), createDiscountCampaign);
router.get('/:id', authMiddleware, hasAnyPermission('discount.view', 'discount.update'), getCampaignById);
router.patch('/:id/status', authMiddleware, hasAnyPermission('discount.status_update', 'discount.update'), toggleCampaignStatus);
router.patch('/:id', authMiddleware, hasAnyPermission('discount.update'), updateDiscountCampaign);
router.delete('/:id', authMiddleware, hasAnyPermission('discount.delete'), deleteCampaign);

module.exports = router;
