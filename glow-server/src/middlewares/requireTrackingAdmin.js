const prisma = require('../utils/db');

// Tracking connections (Pixel, GTM, Google Analytics, Conversions API): admin-panel users whose
// role has cms.update, the same permission that opens the Pixel, GTM & GA page. Use after authMiddleware.
const requireTrackingAdmin = async (req, res, next) => {
    try {
        const admin = await prisma.adminUser.findFirst({
            where: { authId: req.user?.id || '__none__' },
            select: { role: { select: { permissions: { select: { permission: { select: { slug: true } } } } } } },
        });
        if (!admin) return res.status(403).json({ success: false, message: 'Admin access required' });
        const has = (admin.role?.permissions || []).some((p) => p.permission.slug === 'cms.update');
        if (!has) return res.status(403).json({ success: false, message: 'Permission denied' });
        next();
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

module.exports = { requireTrackingAdmin };
