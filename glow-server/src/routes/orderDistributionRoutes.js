const express = require("express");
const router = express.Router();
const { authMiddleware } = require("../middlewares/authMiddleware");
const { requirePanelPermission } = require("../middlewares/permissionMiddleware");
const { getDistribution, saveDistribution } = require("../controllers/orderDistributionController");

// Settings -> General Settings -> Order Management -> Order Distribution
router.get("/", authMiddleware, requirePanelPermission("general_settings.order_distribution"), getDistribution);
router.put("/", authMiddleware, requirePanelPermission("general_settings.order_distribution"), saveDistribution);

module.exports = router;
