const prisma = require('../utils/db');

// Admin-panel users only (use after authMiddleware): customers with a token are refused
const requireAdminUser = async (req, res, next) => {
    try {
        const email = String(req.user?.email || '').toLowerCase();
        const admin = await prisma.adminUser.findFirst({
            where: { OR: [{ authId: req.user?.id || '__none__' }, ...(email ? [{ email: { equals: email, mode: 'insensitive' } }] : [])] },
            select: { id: true },
        });
        if (!admin) return res.status(403).json({ success: false, message: 'Admin access required' });
        next();
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

module.exports = { requireAdminUser };
