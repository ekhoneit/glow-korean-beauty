const prisma = require("../utils/db");

exports.hasPermission = (permissionSlug) => {
    return async (req, res, next) => {
        try {
            const admin = await prisma.adminUser.findFirst({
                where: {
                    authId: req.user.id,
                },
                include: {
                    role: {
                        include: {
                            permissions: {
                                include: {
                                    permission: true,
                                },
                            },
                        },
                    },
                },
            });

            if (!admin) {
                return res.status(403).json({
                    success: false,
                    message: "Admin not found",
                });
            }

            const permissions = admin.role.permissions.map(
                (item) => item.permission.slug
            );

            if (!permissions.includes(permissionSlug)) {
                return res.status(403).json({
                    success: false,
                    message: "Permission denied",
                });
            }

            next();
        } catch (err) {
            console.error(err);

            return res.status(500).json({
                success: false,
                message: err.message,
            });
        }
    };
};



// For used example in route 
// router.patch("/:id", authMiddleware, hasPermission("order.update"), updateOrder);

// Passes when the admin's role holds any one of the given permissions. Use after authMiddleware.
exports.hasAnyPermission = (...slugs) => async (req, res, next) => {
    try {
        const admin = await prisma.adminUser.findFirst({
            where: { authId: req.user?.id || "__none__" },
            select: { role: { select: { permissions: { select: { permission: { select: { slug: true } } } } } } },
        });
        if (!admin) return res.status(403).json({ success: false, message: "Admin access required" });
        const has = new Set((admin.role?.permissions || []).map((p) => p.permission.slug));
        if (!slugs.some((s) => has.has(s))) return res.status(403).json({ success: false, message: "Permission denied" });
        next();
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// Same rule as the admin panel's hasPermission(): a role whose name contains "admin" holds
// everything; any other role needs the permission itself. Use it where the panel shows a
// button only to that permission, so what a user sees is exactly what the API lets them do.
exports.requirePanelPermission = (permissionSlug) => {
    const wanted = Array.isArray(permissionSlug) ? permissionSlug : [permissionSlug];
    return async (req, res, next) => {
        try {
            const admin = await prisma.adminUser.findFirst({
                where: { authId: req.user?.id },
                select: { role: { select: { name: true, permissions: { select: { permission: { select: { slug: true } } } } } } },
            });
            if (!admin) return res.status(403).json({ success: false, message: "Admin not found" });
            const roleName = String(admin.role?.name || "").toLowerCase();
            const slugs = (admin.role?.permissions || []).map((p) => p.permission.slug);
            if (roleName.includes("admin") || wanted.some((w) => slugs.includes(w))) return next();
            return res.status(403).json({ success: false, message: "You do not have permission to do this" });
        } catch (err) {
            console.error(err);
            return res.status(500).json({ success: false, message: err.message });
        }
    };
};
