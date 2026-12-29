// Order Distribution (General Settings -> Order Management): who works which follow-up order.
//   ON_CLICK  — as before: everyone sees every order, whoever opens it first handles it.
//   ON_ASSIGN — a manager assigns orders to employees; an employee sees only the orders assigned to them.
//   AUTO      — new orders are shared out to the employees automatically, `batchSize` at a time each,
//               the least busy employee first; an employee sees only their own orders.
// A user whose role holds all_orders.assign (and system_admin) always sees every order and can assign.
const prisma = require('./db');

const MODES = ['ON_CLICK', 'ON_ASSIGN', 'AUTO'];
const ASSIGN_PERM = 'all_orders.assign';
// what an employee needs to work their orders; given to a role when it is added to the distribution
const AGENT_PERMS = ['all_orders.view', 'all_orders.log', 'all_orders.convert', 'all_orders.cancel', 'all_orders.performance_own'];
// done orders and tabs without a call are never handed out
const CLOSED_STATUSES = ['Converted', 'Archived', 'Not Interested'];
const NO_CALL_BUCKETS = ['CONFIRMED', 'FAKE'];
const BATCH_MIN = 1, BATCH_MAX = 100, BATCH_DEFAULT = 5;

/** Roles that hold the follow-up view permission (system_admin left out: it manages, it is not an employee). */
async function defaultRoleIds() {
    const roles = await prisma.adminRole.findMany({
        where: { name: { not: 'system_admin' }, permissions: { some: { permission: { slug: 'all_orders.view' } } } },
        select: { id: true },
    });
    return roles.map((r) => r.id);
}

/** The saved settings, with defaults. roleIds is null until the admin saves a list. */
async function readSettings() {
    const row = await prisma.storeSetting.findUnique({ where: { id: 1 }, select: { orderDistribution: true } }).catch(() => null);
    const s = row?.orderDistribution && typeof row.orderDistribution === 'object' ? row.orderDistribution : {};
    const batch = Number(s.batchSize);
    return {
        mode: MODES.includes(s.mode) ? s.mode : 'ON_CLICK',
        roleIds: Array.isArray(s.roleIds) ? s.roleIds.map(String) : null,
        batchSize: Number.isInteger(batch) && batch >= BATCH_MIN && batch <= BATCH_MAX ? batch : BATCH_DEFAULT,
    };
}

async function roleIdsOf(settings) {
    return settings.roleIds === null ? defaultRoleIds() : settings.roleIds;
}

/** Active employees of the distribution roles who can sign in (their sign-in id is the agent id on a task). */
async function employees(settings) {
    const roleIds = await roleIdsOf(settings);
    if (!roleIds.length) return [];
    const users = await prisma.adminUser.findMany({
        where: { roleId: { in: roleIds }, status: 'Active', authId: { not: null } },
        select: { authId: true, name: true, email: true, role: { select: { name: true } } },
        orderBy: { name: 'asc' },
    });
    return users.map((u) => ({ id: u.authId, name: u.name || u.email, email: u.email, role: u.role?.name || '' }));
}

async function slugsOf(user) {
    if (!user?.id) return { admin: null, slugs: new Set() };
    const email = String(user.email || '').toLowerCase();
    const admin = await prisma.adminUser.findFirst({
        where: { OR: [{ authId: user.id }, ...(email ? [{ email: { equals: email, mode: 'insensitive' } }] : [])] },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    return { admin, slugs: new Set((admin?.role?.permissions || []).map((p) => p.permission.slug)) };
}

/**
 * What this user may see in Follow-up.
 * restricted: sees only the orders assigned to them. canAssign: may assign orders to employees.
 */
async function accessFor(user) {
    const [settings, { admin, slugs }] = await Promise.all([readSettings(), slugsOf(user)]);
    const canAssign = slugs.has(ASSIGN_PERM) || admin?.role?.name === 'system_admin';
    return { settings, mode: settings.mode, canAssign, restricted: settings.mode !== 'ON_CLICK' && !canAssign };
}

/** A restricted user may only work an order assigned to them. */
function mayWork(access, task, user) {
    return !access.restricted || (task && user?.id && task.assignedAgentId === user.id);
}

/** Open, unassigned orders that wait for an employee. */
const poolWhere = () => ({ assignedAgentId: null, status: { notIn: CLOSED_STATUSES }, bucket: { notIn: NO_CALL_BUCKETS } });

let running = false;
let lastRun = 0;
/**
 * AUTO mode: hand the waiting orders to the employees, batchSize at a time each, least busy first.
 * Safe to call often: it runs once at a time and at most every 15 seconds unless forced.
 */
async function autoDistribute({ force = false } = {}) {
    if (running || (!force && Date.now() - lastRun < 15000)) return 0;
    running = true;
    lastRun = Date.now();
    try {
        const settings = await readSettings();
        if (settings.mode !== 'AUTO') return 0;
        const team = await employees(settings);
        if (!team.length) return 0;
        const pool = await prisma.followUpTask.findMany({
            where: poolWhere(),
            orderBy: { createdAt: 'asc' },
            select: { id: true, bucket: true },
            take: 2000,
        });
        if (!pool.length) return 0;

        const loads = await prisma.followUpTask.groupBy({
            by: ['assignedAgentId'],
            where: { assignedAgentId: { in: team.map((e) => e.id) }, status: { notIn: CLOSED_STATUSES }, bucket: { notIn: NO_CALL_BUCKETS } },
            _count: { _all: true },
        });
        const load = new Map(loads.map((l) => [l.assignedAgentId, l._count._all]));
        const queue = team.map((e) => ({ ...e, load: load.get(e.id) || 0 }));

        let given = 0;
        for (let i = 0; i < pool.length; i += settings.batchSize) {
            queue.sort((a, b) => a.load - b.load || a.name.localeCompare(b.name));
            const emp = queue[0];
            const chunk = pool.slice(i, i + settings.batchSize);
            const ids = chunk.map((t) => t.id);
            // only orders still unassigned (someone may have taken one meanwhile)
            const free = await prisma.followUpTask.findMany({ where: { id: { in: ids }, assignedAgentId: null }, select: { id: true, bucket: true } });
            if (!free.length) continue;
            await prisma.followUpTask.updateMany({
                where: { id: { in: free.map((t) => t.id) }, assignedAgentId: null },
                data: { assignedAgentId: emp.id, assignedAgentName: emp.name },
            });
            await prisma.followUpLog.createMany({
                data: free.map((t) => ({
                    followUpTaskId: t.id,
                    agentId: null,
                    agentName: 'Auto Distribution',
                    disposition: 'Assigned',
                    sourceBucket: t.bucket,
                    note: `Auto assigned to ${emp.name}`,
                })),
            });
            emp.load += free.length;
            given += free.length;
        }
        return given;
    } catch (e) {
        console.error('[order-distribution] auto failed:', e.message);
        return 0;
    } finally {
        running = false;
    }
}

module.exports = {
    MODES, ASSIGN_PERM, AGENT_PERMS, CLOSED_STATUSES, NO_CALL_BUCKETS, BATCH_MIN, BATCH_MAX,
    readSettings, roleIdsOf, defaultRoleIds, employees, accessFor, mayWork, autoDistribute, poolWhere,
};
