const express = require("express");
const router = express.Router();
const { authMiddleware } = require("../middlewares/authMiddleware");
const { hasPermission } = require("../middlewares/permissionMiddleware");
const { listEmployeeSales, createEmployeeSale, cancelEmployeeSale } = require("../controllers/employeeSaleController");

// /api/employee-sales
router.get("/", authMiddleware, hasPermission("employee_sale.view"), listEmployeeSales);
router.post("/", authMiddleware, hasPermission("employee_sale.create"), createEmployeeSale);
router.post("/:id/cancel", authMiddleware, hasPermission("employee_sale.cancel"), cancelEmployeeSale);

module.exports = router;
