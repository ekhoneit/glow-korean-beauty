// Admin panel activity used by Agent Performance (active minutes, order handle time)
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middlewares/authMiddleware');
const agentTime = require('../services/agentTime');

const SOURCES = new Set(['MANAGE', 'DETAILS', 'FOLLOW_UP']);

// once a minute while the panel is in use
router.post('/ping', authMiddleware, async (req, res) => {
    await agentTime.ping(req.user);
    res.json({ success: true });
});

// an order (or follow-up task) was opened to work on
router.post('/open', authMiddleware, async (req, res) => {
    const orderId = parseInt(req.body?.orderId, 10) || null;
    const taskId = parseInt(req.body?.taskId, 10) || null;
    const source = SOURCES.has(req.body?.source) ? req.body.source : 'MANAGE';
    if (!orderId && !taskId) return res.status(400).json({ success: false, message: 'orderId or taskId is required' });
    await agentTime.openHandle(req.user, { orderId, taskId, source });
    res.json({ success: true });
});

module.exports = router;
