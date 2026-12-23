const express = require('express');
const router = express.Router();
const c = require('../controllers/stockLocationController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { requireAdminUser } = require('../middlewares/requireAdminUser');

// Stores and warehouses: signed-in admin-panel users only
router.use(authMiddleware, requireAdminUser);

router.get('/', c.listLocations);
router.post('/', c.createLocation);
router.patch('/:id', c.updateLocation);
router.delete('/:id', c.deleteLocation);

module.exports = router;
