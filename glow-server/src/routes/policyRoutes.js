const express = require('express');
const { listPolicies, listPoliciesAdmin, getPolicy, savePolicy } = require('../controllers/policyController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { hasAnyPermission } = require('../middlewares/permissionMiddleware');

const router = express.Router();

router.get('/', listPolicies);
router.get('/admin/all', authMiddleware, hasAnyPermission('cms.view', 'cms.update'), listPoliciesAdmin);
router.get('/:slug', getPolicy);
router.put('/:slug', authMiddleware, hasAnyPermission('cms.update', 'cms.create'), savePolicy);

module.exports = router;
