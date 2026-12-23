// src/utils/ensurePermissions.js
// Idempotent startup sync: every permission in src/utils/permissionList.js exists in the
// database and system_admin holds all of them. Keeps deployed stores in step without
// re-running prisma/seed.js (the seed also resets demo catalog data).
const prisma = require('./db');
const { ALL_PERMISSIONS } = require('./permissionList');

const REQUIRED_PERMISSIONS = ALL_PERMISSIONS;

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
    // agents see their own follow-up numbers; seeing every agent is granted by an admin
    'follow_up.performance_own': 'follow_up.view',
    // whoever sees the Ads P&L sees the ROI dashboard
    'roi.view': 'marketing.pnl_view',
    'roi.export': 'marketing.pnl_export',
    // accounting staff see and enter investments / withdrawals; cancelling one is granted by an admin
    'accounting.fund_view': 'accounting.view',
    'accounting.fund_create': 'accounting.view',
    // Ads Manager (Meta / Google ad data) for whoever already sees the Ads P&L
    'marketing.ads_manager_view': 'marketing.pnl_view',
    'marketing.ads_manager_export': 'marketing.pnl_view',
    'marketing.pnl_export': 'marketing.pnl_view',
    'marketing.agent_confirmations_view': 'marketing.pnl_view',
    // connections were on cms.update before they got their own permission
    'marketing.ads_manager_connect': 'cms.update',
    'analytics.ga_connect': 'cms.update',
    'analytics.capi_manage': 'cms.update',
    // Mark as Fake used to come with the cancel permission
    'follow_up.mark_fake': ['follow_up.cancel', 'follow_up.manage'],
    // Inventory -> Stores / Warehouses for whoever already manages stock
    'stock_location.view': 'manage_stock.view',
    'stock_location.manage': 'manage_stock.update',
};

const ROLE_PERMISSIONS = {
    packaging_staff: ['packaging.view', 'packaging.update_status', 'packaging.dispatch', 'packaging.print'],
    // enters ad spend only; never sees sales, cost or profit
    marketer: ['marketing.ad_spend_create'],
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
        const parents = Array.isArray(parent) ? parent : [parent];
        const holders = await prisma.rolePermission.findMany({
            where: { permission: { slug: { in: parents } } },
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
