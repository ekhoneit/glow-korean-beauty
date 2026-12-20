// Agent time tracking for Agent Performance:
//  - active time: the admin panel pings once a minute while a staff member is using it
//  - handle time: an agent opens an order (Manage / details / follow-up task) -> changes its status
//  - lead to confirm: order placed -> first confirmed (OnlineOrder.confirmedAt), no new data needed
const prisma = require('../utils/db');

const bdDay = (d = new Date()) => new Date(d.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const OPEN_FOR = 24 * 3600 * 1000; // an order left open longer than a day is not "handled" in one sitting

async function nameOf(authId, fallback) {
    if (fallback) return fallback;
    const a = await prisma.adminUser.findFirst({ where: { authId }, select: { name: true } });
    return a?.name || null;
}

// one call a minute from the admin panel; counts at most one minute per ~50 seconds
async function ping(user) {
    if (!user?.id) return;
    const day = bdDay();
    const now = new Date();
    const row = await prisma.staffActiveDay.findUnique({ where: { authId_day: { authId: user.id, day } } });
    if (!row) {
        await prisma.staffActiveDay.create({ data: { authId: user.id, day, name: await nameOf(user.id, user.name), minutes: 1, firstSeenAt: now, lastSeenAt: now } })
            .catch(() => null); // two tabs racing on the first ping of the day
        return;
    }
    if (now - row.lastSeenAt < 50 * 1000) return;
    await prisma.staffActiveDay.update({ where: { id: row.id }, data: { minutes: { increment: 1 }, lastSeenAt: now } });
}

// agent opened an order / follow-up task
async function openHandle(user, { orderId = null, taskId = null, source = 'MANAGE' } = {}) {
    if (!user?.id || (!orderId && !taskId)) return;
    const where = { authId: user.id, closedAt: null, openedAt: { gte: new Date(Date.now() - OPEN_FOR) }, ...(orderId ? { orderId } : { taskId }) };
    if (await prisma.orderHandleTime.findFirst({ where, select: { id: true } })) return; // already timing this one
    let orderNumber = null;
    let fromStatus = null;
    if (orderId) {
        const o = await prisma.onlineOrder.findUnique({ where: { id: orderId }, select: { orderNumber: true, status: true } });
        if (!o) return;
        orderNumber = o.orderNumber;
        fromStatus = o.status;
    } else if (taskId) {
        const t = await prisma.followUpTask.findUnique({ where: { id: taskId }, select: { orderId: true, orderNumber: true, status: true } });
        if (!t) return;
        if (t.orderId) return openHandle(user, { orderId: t.orderId, source });
        orderNumber = t.orderNumber;
        fromStatus = t.status;
    }
    await prisma.orderHandleTime.create({
        data: { authId: user.id, agentName: await nameOf(user.id, user.name), orderId, taskId, orderNumber, source, fromStatus },
    });
}

// the agent changed the order's status: stop their open timer for it
async function closeHandle(user, { orderId = null, taskId = null, toStatus } = {}) {
    if (!user?.id || (!orderId && !taskId) || !toStatus) return;
    const open = await prisma.orderHandleTime.findFirst({
        where: { authId: user.id, closedAt: null, openedAt: { gte: new Date(Date.now() - OPEN_FOR) }, OR: [...(orderId ? [{ orderId }] : []), ...(taskId ? [{ taskId }] : [])] },
        orderBy: { openedAt: 'desc' },
    });
    if (!open) return;
    const now = new Date();
    await prisma.orderHandleTime.update({
        where: { id: open.id },
        data: { closedAt: now, toStatus: String(toStatus), seconds: Math.max(0, Math.round((now - open.openedAt) / 1000)) },
    });
}

// never let tracking break the real action
const safe = (fn) => (...a) => fn(...a).catch((e) => console.warn('[agentTime]', e.message));

const avg = (list) => (list.length ? Math.round(list.reduce((s, x) => s + x, 0) / list.length) : null);
const isConfirm = (s) => /confirm/i.test(String(s || ''));
const isCancel = (s) => /cancel|fake|trash/i.test(String(s || ''));

/**
 * Per agent time numbers for a period. range: { gte?: Date, lte?: Date, startDay?, endDay? }
 * returns Map(authId -> { activeMinutes, activeDays, firstSeenAt, lastSeenAt, handled, handleAvg, confirmHandleAvg,
 *                         cancelHandleAvg, leadConfirmed, leadToConfirmAvg })
 */
async function timeStats(range, agentIds) {
    const ids = agentIds && agentIds.length ? { in: agentIds } : undefined;
    const at = {};
    if (range.gte) at.gte = range.gte;
    if (range.lte) at.lte = range.lte;
    const dayWhere = {};
    if (range.startDay) dayWhere.gte = range.startDay;
    if (range.endDay) dayWhere.lte = range.endDay;

    const [days, handles, orders] = await Promise.all([
        prisma.staffActiveDay.findMany({ where: { ...(ids ? { authId: ids } : {}), ...(Object.keys(dayWhere).length ? { day: dayWhere } : {}) } }),
        prisma.orderHandleTime.findMany({
            where: { ...(ids ? { authId: ids } : {}), closedAt: { not: null, ...at } },
            select: { authId: true, seconds: true, toStatus: true },
        }),
        prisma.onlineOrder.findMany({
            where: { confirmedByAuthId: ids || { not: null }, confirmedAt: { not: null, ...at } },
            select: { confirmedByAuthId: true, confirmedAt: true, orderDate: true, createdAt: true },
        }),
    ]);

    const out = new Map();
    const row = (id) => {
        if (!out.has(id)) out.set(id, { activeMinutes: 0, activeDays: 0, firstSeenAt: null, lastSeenAt: null, _h: [], _hc: [], _hx: [], _lead: [] });
        return out.get(id);
    };
    for (const d of days) {
        const r = row(d.authId);
        r.activeMinutes += d.minutes;
        r.activeDays += 1;
        if (!r.lastSeenAt || d.lastSeenAt > r.lastSeenAt) r.lastSeenAt = d.lastSeenAt;
    }
    // today's first login per agent
    const today = bdDay();
    for (const d of days) if (d.day === today) row(d.authId).firstSeenAt = d.firstSeenAt;
    for (const h of handles) {
        const r = row(h.authId);
        r._h.push(h.seconds || 0);
        if (isConfirm(h.toStatus)) r._hc.push(h.seconds || 0);
        else if (isCancel(h.toStatus)) r._hx.push(h.seconds || 0);
    }
    for (const o of orders) {
        // orders made already confirmed (by the team) have no waiting lead: left out
        const placed = o.orderDate || o.createdAt;
        const secs = Math.round((o.confirmedAt - placed) / 1000);
        if (Math.abs(o.confirmedAt - o.createdAt) < 5000 || secs < 0) continue;
        row(o.confirmedByAuthId)._lead.push(secs);
    }
    for (const r of out.values()) {
        r.handled = r._h.length;
        r.handleAvg = avg(r._h);
        r.confirmHandleAvg = avg(r._hc);
        r.cancelHandleAvg = avg(r._hx);
        r.leadConfirmed = r._lead.length;
        r.leadToConfirmAvg = avg(r._lead);
        delete r._h; delete r._hc; delete r._hx; delete r._lead;
    }
    return out;
}

module.exports = {
    bdDay,
    ping: safe(ping),
    openHandle: safe(openHandle),
    closeHandle: safe(closeHandle),
    timeStats,
    avg,
};
