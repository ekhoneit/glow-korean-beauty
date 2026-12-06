// src/utils/ensurePermissions.js
// Idempotent startup sync for permissions added after a store was first seeded.
// Keeps already-deployed client databases in step with prisma/seed.js without
// re-running the seed (the seed also resets demo catalog data).
// When adding a permission: add it to prisma/seed.js AND to this list.
const prisma = require('./db');

const REQUIRED_PERMISSIONS = [
    { module: 'packaging', action: 'view', slug: 'packaging.view' },
    { module: 'packaging', action: 'update_status', slug: 'packaging.update_status' },
    { module: 'packaging', action: 'dispatch', slug: 'packaging.dispatch' },
    { module: 'packaging', action: 'print', slug: 'packaging.print' },
    { module: 'inventory', action: 'view', slug: 'inventory.view' },
    { module: 'supplier', action: 'view', slug: 'supplier.view' },
    { module: 'supplier', action: 'manage', slug: 'supplier.manage' },
    { module: 'purchase', action: 'view', slug: 'purchase.view' },
    { module: 'purchase', action: 'manage', slug: 'purchase.manage' },
    { module: 'stock_adjustment', action: 'view', slug: 'stock_adjustment.view' },
    { module: 'stock_adjustment', action: 'update_stock', slug: 'stock_adjustment.update_stock' },
];

// A newly added permission is given once to every role that already holds the
// older permission it grew out of (later removals by the admin are respected).
const INHERIT_FROM = {
    'inventory.view': 'manage_stock.view',
    'supplier.view': 'manage_stock.view',
    'purchase.view': 'manage_stock.view',
    'stock_adjustment.view': 'manage_stock.view',
    'supplier.manage': 'manage_stock.update',
    'purchase.manage': 'manage_stock.update',
    'stock_adjustment.update_stock': 'manage_stock.update',
};

const ROLE_PERMISSIONS = {
    packaging_staff: ['packaging.view', 'packaging.update_status', 'packaging.dispatch', 'packaging.print'],
};

async function ensurePermissions() {
    const before = await prisma.permission.findMany({
        where: { slug: { in: REQUIRED_PERMISSIONS.map((p) => p.slug) } },
        select: { slug: true },
    });
    const isNew = new Set(REQUIRED_PERMISSIONS.map((p) => p.slug).filter((s) => !before.some((b) => b.slug === s)));
    await prisma.permission.createMany({ data: REQUIRED_PERMISSIONS, skipDuplicates: true });
    const perms = await prisma.permission.findMany({
        where: { slug: { in: REQUIRED_PERMISSIONS.map((p) => p.slug) } },
        select: { id: true, slug: true },
    });
    const idBySlug = Object.fromEntries(perms.map((p) => [p.slug, p.id]));

    // system_admin always holds every permission
    const admin = await prisma.adminRole.findUnique({ where: { name: 'system_admin' } });
    if (admin) {
        await prisma.rolePermission.createMany({
            data: perms.map((p) => ({ roleId: admin.id, permissionId: p.id })),
            skipDuplicates: true,
        });
    }
    for (const [roleName, slugs] of Object.entries(ROLE_PERMISSIONS)) {
        const role = await prisma.adminRole.upsert({ where: { name: roleName }, update: {}, create: { name: roleName } });
        await prisma.rolePermission.createMany({
            data: slugs.filter((s) => idBySlug[s]).map((s) => ({ roleId: role.id, permissionId: idBySlug[s] })),
            skipDuplicates: true,
        });
    }
    for (const [slug, parent] of Object.entries(INHERIT_FROM)) {
        if (!isNew.has(slug) || !idBySlug[slug]) continue;
        const holders = await prisma.rolePermission.findMany({
            where: { permission: { slug: parent } },
            select: { roleId: true },
        });
        if (holders.length) {
            await prisma.rolePermission.createMany({
                data: holders.map((h) => ({ roleId: h.roleId, permissionId: idBySlug[slug] })),
                skipDuplicates: true,
            });
        }
    }
    return perms.length;
}

module.exports = { ensurePermissions, REQUIRED_PERMISSIONS };
