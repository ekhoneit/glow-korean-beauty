const prisma = require('../utils/db');
const D = require('../utils/orderDistribution');

// GET /api/order-distribution — the settings page: mode, roles, batch size, the team
exports.getDistribution = async (req, res) => {
    try {
        const settings = await D.readSettings();
        const roleIds = await D.roleIdsOf(settings);
        const [roles, team, waiting] = await Promise.all([
            prisma.adminRole.findMany({
                select: {
                    id: true,
                    name: true,
                    _count: { select: { users: true } },
                    permissions: { where: { permission: { slug: { in: ['all_orders.view', D.ASSIGN_PERM] } } }, select: { permission: { select: { slug: true } } } },
                },
                orderBy: { name: 'asc' },
            }),
            D.employees(settings),
            prisma.followUpTask.count({ where: D.poolWhere() }),
        ]);
        return res.json({
            success: true,
            settings: { ...settings, roleIds },
            usingDefaultRoles: settings.roleIds === null,
            roles: roles.map((r) => {
                const slugs = r.permissions.map((p) => p.permission.slug);
                return {
                    id: r.id,
                    name: r.name,
                    users: r._count.users,
                    hasFollowUp: slugs.includes('all_orders.view'),
                    canAssign: slugs.includes(D.ASSIGN_PERM) || r.name === 'system_admin',
                    selected: roleIds.includes(r.id),
                };
            }),
            employees: team,
            waiting,
            limits: { batchMin: D.BATCH_MIN, batchMax: D.BATCH_MAX },
            agentPermissions: D.AGENT_PERMS,
        });
    } catch (error) {
        console.error('getDistribution error:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// PUT /api/order-distribution — save; a role added here gets the permissions to work its orders
exports.saveDistribution = async (req, res) => {
    try {
        const { mode, roleIds, batchSize } = req.body || {};
        if (!D.MODES.includes(mode)) return res.status(400).json({ success: false, message: 'Choose On Click, On Assign or Auto Distribution' });
        if (!Array.isArray(roleIds)) return res.status(400).json({ success: false, message: 'Roles are missing' });
        const batch = Number(batchSize);
        if (!Number.isInteger(batch) || batch < D.BATCH_MIN || batch > D.BATCH_MAX) {
            return res.status(400).json({ success: false, message: `Orders per employee must be ${D.BATCH_MIN} to ${D.BATCH_MAX}` });
        }
        const ids = [...new Set(roleIds.map(String))];
        const found = await prisma.adminRole.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
        if (found.length !== ids.length) return res.status(400).json({ success: false, message: 'A chosen role no longer exists' });
        if (mode !== 'ON_CLICK' && !ids.length) return res.status(400).json({ success: false, message: 'Choose at least one role to get orders' });

        // the chosen roles can open All Orders and work their orders
        const perms = await prisma.permission.findMany({ where: { slug: { in: D.AGENT_PERMS } }, select: { id: true } });
        if (ids.length && perms.length) {
            await prisma.rolePermission.createMany({
                data: ids.flatMap((roleId) => perms.map((p) => ({ roleId, permissionId: p.id }))),
                skipDuplicates: true,
            });
        }

        const current = await prisma.storeSetting.findUnique({ where: { id: 1 }, select: { id: true } });
        const value = { mode, roleIds: ids, batchSize: batch };
        if (current) await prisma.storeSetting.update({ where: { id: 1 }, data: { orderDistribution: value } });
        else await prisma.storeSetting.create({ data: { id: 1, orderDistribution: value } });

        const given = mode === 'AUTO' ? await D.autoDistribute({ force: true }) : 0;
        return res.json({
            success: true,
            message: given ? `Saved — ${given} waiting order(s) shared out to the team` : 'Order distribution saved',
            settings: value,
            given,
        });
    } catch (error) {
        console.error('saveDistribution error:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// GET /api/follow-ups/team — employees to assign orders to, with how many open orders each has
exports.getTeam = async (req, res) => {
    try {
        const access = await D.accessFor(req.user);
        if (!access.canAssign) return res.status(403).json({ success: false, message: 'Only a manager can assign orders' });
        const team = await D.employees(access.settings);
        const loads = team.length
            ? await prisma.followUpTask.groupBy({
                by: ['assignedAgentId'],
                where: { assignedAgentId: { in: team.map((e) => e.id) }, status: { notIn: D.CLOSED_STATUSES }, bucket: { notIn: D.NO_CALL_BUCKETS } },
                _count: { _all: true },
            })
            : [];
        const load = new Map(loads.map((l) => [l.assignedAgentId, l._count._all]));
        return res.json({ success: true, mode: access.mode, employees: team.map((e) => ({ ...e, open: load.get(e.id) || 0 })) });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// POST /api/follow-ups/assign { taskIds, agentId } — give orders to an employee (agentId null: take them back)
exports.assignTasks = async (req, res) => {
    try {
        const access = await D.accessFor(req.user);
        if (!access.canAssign) return res.status(403).json({ success: false, message: 'Only a manager can assign orders' });
        const taskIds = [...new Set((Array.isArray(req.body?.taskIds) ? req.body.taskIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (!taskIds.length) return res.status(400).json({ success: false, message: 'Select at least one order' });
        if (taskIds.length > 1000) return res.status(400).json({ success: false, message: 'Assign at most 1000 orders at a time' });

        let emp = null;
        const agentId = req.body?.agentId ? String(req.body.agentId) : null;
        if (agentId) {
            emp = (await D.employees(access.settings)).find((e) => e.id === agentId);
            if (!emp) return res.status(400).json({ success: false, message: 'This employee is not in the order distribution team (Settings → General Settings → Order Distribution)' });
        }

        const tasks = await prisma.followUpTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, bucket: true } });
        if (!tasks.length) return res.status(404).json({ success: false, message: 'Orders not found' });
        const by = req.user?.name || req.user?.email || 'Manager';
        await prisma.$transaction([
            prisma.followUpTask.updateMany({
                where: { id: { in: tasks.map((t) => t.id) } },
                data: { assignedAgentId: emp ? emp.id : null, assignedAgentName: emp ? emp.name : null },
            }),
            prisma.followUpLog.createMany({
                data: tasks.map((t) => ({
                    followUpTaskId: t.id,
                    agentId: req.user?.id || null,
                    agentName: by,
                    disposition: emp ? 'Assigned' : 'Unassigned',
                    sourceBucket: t.bucket,
                    note: emp ? `Assigned to ${emp.name}` : 'Taken back from the employee',
                })),
            }),
        ]);
        const updated = await prisma.followUpTask.findMany({
            where: { id: { in: tasks.map((t) => t.id) } },
            include: { logs: { orderBy: { createdAt: 'desc' } } },
        });
        return res.json({
            success: true,
            message: emp ? `${tasks.length} order(s) assigned to ${emp.name}` : `${tasks.length} order(s) unassigned`,
            tasks: updated,
        });
    } catch (error) {
        console.error('assignTasks error:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
