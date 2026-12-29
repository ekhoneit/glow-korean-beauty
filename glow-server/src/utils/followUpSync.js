const prisma = require('./db');

// Order statuses after confirmation: the order went ahead, so its follow-up sits in Confirmed
const AFTER_CONFIRM = ["Confirmed", "Processing", "ReadyToShip", "InCourier", "Shipped", "ShipLater", "PreOrder"];

/**
 * The follow-up tab (bucket) and task fields that match an order's status.
 * withCourier: the parcel is with Steadfast / Pathao (a courier "Hold" is not a call-back hold).
 * Returns null when the status does not move the task (e.g. Delivered: the repeat campaign handles it).
 */
function taskFieldsForOrder(order, task, { withCourier = false, holdUntil } = {}) {
    const st = order.status;
    const total = Number(order.grandTotal || 0);
    const closed = ["Converted", "Archived", "Not Interested", "On Hold"].includes(task?.status);
    if (st === "Pending") {
        return {
            bucket: "PENDING_CONFIRMATION",
            followUpType: "Order Confirmation",
            // back in the call list
            status: closed || !task ? "Pending" : task.status,
            recoveredRevenue: 0,
            ...(closed ? { nextFollowUpAt: new Date() } : {}),
        };
    }
    if (st === "Hold" && !withCourier) {
        return {
            bucket: "HOLD",
            followUpType: "On Hold",
            status: "On Hold",
            recoveredRevenue: 0,
            // the day to call again (optional); kept when not given
            ...(holdUntil !== undefined ? { nextFollowUpAt: holdUntil } : {}),
        };
    }
    if (AFTER_CONFIRM.includes(st) || (st === "Hold" && withCourier)) {
        return { bucket: "CONFIRMED", followUpType: "Confirmed Order", status: "Converted", recoveredRevenue: total };
    }
    if (["Cancelled", "Returned"].includes(st)) {
        return {
            bucket: "CANCELLED",
            followUpType: st === "Returned" || withCourier ? "Courier Return" : "Cancelled Order",
            status: task?.bucket === "CANCELLED" ? task.status : "Pending",
            recoveredRevenue: 0,
        };
    }
    if (st === "Fake") return { bucket: "FAKE", followUpType: "Fake Order", status: "Archived" };
    if (st === "Trash") return task?.status === "Converted" ? null : { status: "Archived" };
    return null;
}

/** Moves an order's follow-up task(s) to the tab of the order's current status. */
async function syncTasksWithOrder(order, opts = {}) {
    if (!order?.id) return 0;
    const tasks = await prisma.followUpTask.findMany({
        where: { orderId: order.id },
        select: { id: true, bucket: true, status: true },
    });
    let withCourier = opts.withCourier;
    if (withCourier === undefined) {
        const sh = await prisma.shipment.findUnique({ where: { orderId: order.id }, select: { status: true } }).catch(() => null);
        withCourier = Boolean(sh && !["Cancelled", "Returned"].includes(sh.status));
    }
    let moved = 0;
    for (const t of tasks) {
        // a repeat campaign task stays where it is while the order is delivered
        if (t.bucket === "REPEAT_REFILL" && order.status === "Delivered") continue;
        const data = taskFieldsForOrder(order, t, { ...opts, withCourier });
        if (!data) continue;
        await prisma.followUpTask.update({ where: { id: t.id }, data });
        moved++;
    }
    return moved;
}

module.exports = { taskFieldsForOrder, syncTasksWithOrder, AFTER_CONFIRM };
