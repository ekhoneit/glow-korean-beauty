const express = require('express');
const {
    createAdmin,
    createAdminAccount,
    getAllAdmin,
    getAdminByEmail,
    updateAdminUserRole,
    deleteAdminUser,
    getAdminProfile, 
    updateAdminStatus} = require("../controllers/adminController");
const { authMiddleware } = require("../middlewares/authMiddleware");
const { hasPermission } = require("../middlewares/permissionMiddleware");
const router = express.Router();


router.post('/', authMiddleware, createAdmin);
router.post('/create-account', authMiddleware, hasPermission("role_management.create"), createAdminAccount);
router.get('/', authMiddleware, getAllAdmin);
router.get('/email/:email', authMiddleware, getAdminByEmail);
router.patch("/users/:userId/role", authMiddleware, updateAdminUserRole);
router.delete("/users/:userId", authMiddleware, deleteAdminUser);
router.patch("/users/:userId/status", authMiddleware, updateAdminStatus);
router.get("/profile", authMiddleware, getAdminProfile);


module.exports = router;



// Rooute is --->  /api/admin-user