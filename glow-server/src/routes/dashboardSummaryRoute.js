// routes/dashboardSummaryRoutes.js
const express = require('express');
const router = express.Router();

const { authMiddleware } = require("../middlewares/authMiddleware");
const { hasAnyPermission } = require("../middlewares/permissionMiddleware");
const { getDashboardSummary } = require('../controllers/dashboardSummaryController');


// sales figures: only for users allowed to see the dashboard
router.get('/summary', authMiddleware, hasAnyPermission('dashboard.view'), getDashboardSummary);

module.exports = router;