const express = require('express');
const { listFaqs, listFaqsAdmin, createFaq, updateFaq, deleteFaq } = require('../controllers/faqController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { hasAnyPermission } = require('../middlewares/permissionMiddleware');

const router = express.Router();

router.get('/', listFaqs);
router.get('/admin/all', authMiddleware, hasAnyPermission('cms.view', 'cms.update'), listFaqsAdmin);
router.post('/', authMiddleware, hasAnyPermission('cms.create', 'cms.update'), createFaq);
router.put('/:id', authMiddleware, hasAnyPermission('cms.update'), updateFaq);
router.delete('/:id', authMiddleware, hasAnyPermission('cms.delete', 'cms.update'), deleteFaq);

module.exports = router;
