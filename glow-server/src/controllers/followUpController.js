const { PrismaClient } = require("@prisma/client");
const prisma = require('../utils/db');
const { restoreOrderStockInTransaction } = require('./shipmentController');
const { cachedSummaries, normalizePhone } = require('../services/courier/fraudCheckService');
const { readAdvanceInput, applyOrderAdvance } = require('../utils/orderAdvance');
const { confirmStamp } = require('../utils/orderConfirm');
const agentTime = require('../services/agentTime');
const { taskFieldsForOrder } = require('../utils/followUpSync');
const distribution = require('../utils/orderDistribution');

// order total after product discounts and redeemed points, without delivery (same every time it is read)
function itemsNet(order) {
  const items = order.orderItems || [];
  if (!items.length) return Math.max(0, Number(order.grandTotal || 0) - Number(order.shippingCost || 0));
  const lines = items.reduce((s, i) => s + Number(i.lineTotal || 0), 0);
  return Math.max(0, Math.round((lines - Number(order.voucher_promo || 0)) * 100) / 100);
}

// Who handles the order after someone acts on it. On Click: whoever acted. On Assign / Auto: the
// employee it was given to keeps it (a manager helping out does not take it away); the actions'
// logs still record who did what, so Agent Performance stays right.
async function ownerAfterAction(task, agentId, agentName) {
  const { mode } = await distribution.readSettings();
  if (mode !== "ON_CLICK" && task.assignedAgentId) {
    return { assignedAgentId: task.assignedAgentId, assignedAgentName: task.assignedAgentName };
  }
  return {
    assignedAgentId: agentId || task.assignedAgentId,
    assignedAgentName: agentId ? agentName : task.assignedAgentName || agentName,
  };
}

// Order Distribution: an employee who only sees their own orders may only work those
async function blockOthersTask(req, res, task) {
  const access = await distribution.accessFor(req.user);
  if (distribution.mayWork(access, task, req.user)) return false;
  res.status(403).json({ success: false, message: "This order is assigned to another employee" });
  return true;
}

// An order that is with the courier is controlled by Steadfast/Pathao only
// Once submitted to the courier (even if it later cancelled or returned it) the status is never changed by hand
const isWithCourier = async (orderId) => {
  if (!orderId) return false;
  const [sh, ord] = await Promise.all([
    prisma.shipment.findUnique({ where: { orderId }, select: { status: true } }),
    prisma.onlineOrder.findUnique({ where: { id: orderId }, select: { status: true } }),
  ]);
  return Boolean(sh) || ["InCourier", "Shipped"].includes(ord?.status);
};

// Helper: compute customer's delivery success rate & history badge from Order table
async function computeCustomerMetrics(phone, customerId) {
  if (!phone && !customerId) {
    return { badge: "New", successRate: 100 };
  }
  let orders = [];
  try {
    if (customerId) {
      orders = await prisma.onlineOrder.findMany({
        where: { customerId: Number(customerId) },
        select: { id: true, status: true, grandTotal: true },
      });
    } else if (phone) {
      orders = await prisma.onlineOrder.findMany({
        where: { customer: { phone } },
        select: { id: true, status: true, grandTotal: true },
      });
    }
  } catch {
    orders = [];
  }

  // Courier-wide history of this number (saved by the fraud check, no courier call here)
  let courier = null;
  try {
    let ph = phone;
    if (!ph && customerId) {
      ph = (await prisma.customer.findUnique({ where: { id: Number(customerId) }, select: { phone: true } }))?.phone;
    }
    const key = normalizePhone(ph);
    if (key) courier = (await cachedSummaries([key])).summaries[key] || null;
  } catch {
    courier = null;
  }
  const applyCourier = (m) => {
    if (!courier) return m;
    const out = { ...m };
    if (courier.total > 0 && courier.ratio != null) out.successRate = Math.round(courier.ratio);
    if (courier.risk === "high") out.badge = "High Return Risk";
    return out;
  };

  if (orders.length === 0) return applyCourier({ badge: "New", successRate: 100 });

  const delivered = orders.filter((o) => o.status === "Delivered").length;
  const returnedOrCancelled = orders.filter((o) =>
    ["Returned", "Cancelled"].includes(o.status)
  ).length;
  const totalFinished = delivered + returnedOrCancelled;
  const successRate =
    totalFinished > 0 ? Math.round((delivered / totalFinished) * 100) : 100;
  const maxOrderVal = Math.max(
    ...orders.map((o) => Number(o.grandTotal || 0)),
    0
  );

  // "Repeat" = the customer has ordered before (2+ orders, this one included)
  let badge = orders.length >= 2 ? "Repeat" : "New";
  if (successRate < 60 && returnedOrCancelled >= 2) {
    badge = "High Return Risk";
  } else if (maxOrderVal >= 25000 || orders.length >= 3) {
    badge = "VIP";
  }

  return applyCourier({ badge, successRate });
}

// IP + device that checkout stores in the order note: "[IP: x]" / "[Device: y]"
const readOrderFingerprint = (note) => {
  const s = String(note || "");
  const ip = (s.match(/\[IP: ([^\]\n]+)\]/) || [])[1]?.trim() || "";
  const device = (s.match(/\[Device: ([^\]\n]+)\]/) || [])[1]?.trim() || "";
  return ip.length > 2 && device.length > 10 ? { ip, device } : null;
};

/**
 * For each task's order: other orders placed from the SAME IP and the SAME device
 * within the store's duplicate-order window (Duplicate Orders settings, default 24h).
 * Returns Map(orderId -> [{ id, orderNumber, customerName }]).
 */
async function findDuplicateOrders(orderIds) {
  const result = new Map();
  if (!orderIds.length) return result;
  const [orders, settings] = await Promise.all([
    prisma.onlineOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, note: true, createdAt: true } }),
    prisma.storeSetting.findUnique({ where: { id: 1 }, select: { duplicateOrderWindowHours: true } }).catch(() => null),
  ]);
  const windowMs = Math.max(1, Number(settings?.duplicateOrderWindowHours) || 24) * 3600 * 1000;
  const prints = orders.map((o) => ({ ...o, fp: readOrderFingerprint(o.note) })).filter((o) => o.fp);
  if (!prints.length) return result;
  const ips = [...new Set(prints.map((o) => o.fp.ip))];
  const minTs = Math.min(...prints.map((o) => new Date(o.createdAt).getTime())) - windowMs;
  const maxTs = Math.max(...prints.map((o) => new Date(o.createdAt).getTime())) + windowMs;
  const candidates = await prisma.onlineOrder.findMany({
    where: {
      createdAt: { gte: new Date(minTs), lte: new Date(maxTs) },
      OR: ips.map((ip) => ({ note: { contains: `[IP: ${ip}]` } })),
    },
    select: { id: true, orderNumber: true, note: true, createdAt: true, customer: { select: { fullName: true } } },
  });
  for (const o of prints) {
    const t = new Date(o.createdAt).getTime();
    const dups = candidates.filter((c) => {
      if (c.id === o.id) return false;
      const fp = readOrderFingerprint(c.note);
      return fp && fp.ip === o.fp.ip && fp.device === o.fp.device && Math.abs(new Date(c.createdAt).getTime() - t) <= windowMs;
    });
    if (dups.length) {
      result.set(o.id, dups.map((c) => ({ id: c.id, orderNumber: c.orderNumber, customerName: c.customer?.fullName || "" })));
    }
  }
  return result;
}

// GET /api/follow-ups
exports.getFollowUps = async (req, res) => {
  try {
    const { bucket, status, agentId, search, minAmount, startDate, endDate } =
      req.query;

    // AUTO mode shares new orders out before the list is read
    await distribution.autoDistribute();
    const access = await distribution.accessFor(req.user);
    // an employee (On Assign / Auto) sees only the orders assigned to them
    const mine = access.restricted ? { assignedAgentId: req.user.id } : {};

    const where = { ...mine };
    if (bucket && bucket !== "ALL") where.bucket = bucket;
    if (status && status !== "ALL") where.status = status;
    if (!access.restricted && agentId && agentId !== "ALL") where.assignedAgentId = agentId === "UNASSIGNED" ? null : agentId;
    if (minAmount && Number(minAmount) > 0) {
      where.totalAmount = { gte: Number(minAmount) };
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    if (search) {
      where.OR = [
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: search, mode: "insensitive" } },
        { orderNumber: { contains: search, mode: "insensitive" } },
        { taskCode: { contains: search, mode: "insensitive" } },
      ];
    }

    const [tasks, allTasks] = await Promise.all([prisma.followUpTask.findMany({
      where,
      include: {
        logs: {
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: [{ createdAt: "desc" }],
    }), prisma.followUpTask.findMany({
      where: mine,
      select: {
        id: true,
        bucket: true,
        status: true,
        nextFollowUpAt: true,
        updatedAt: true,
        recoveredRevenue: true,
      },
    })]);

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);
    const tenMinFromNow = new Date(now.getTime() + 10 * 60 * 1000);

    const activeTasks = allTasks.filter(
      (t) => !["Converted", "Archived", "Not Interested"].includes(t.status)
    );

    const todayScheduled = activeTasks.filter(
      (t) =>
        t.nextFollowUpAt &&
        new Date(t.nextFollowUpAt) >= startOfToday &&
        new Date(t.nextFollowUpAt) <= endOfToday
    ).length;

    const overdue = activeTasks.filter(
      (t) => t.nextFollowUpAt && new Date(t.nextFollowUpAt) < now
    ).length;

    const dueSoonCount = activeTasks.filter(
      (t) =>
        t.status === "Call Back Later" &&
        t.nextFollowUpAt &&
        new Date(t.nextFollowUpAt) >= now &&
        new Date(t.nextFollowUpAt) <= tenMinFromNow
    ).length;

    const convertedToday = allTasks.filter(
      (t) =>
        t.status === "Converted" &&
        t.updatedAt &&
        new Date(t.updatedAt) >= startOfToday
    ).length;

    const recoveredRevenue = allTasks
      .filter((t) => t.status === "Converted")
      .reduce((sum, t) => sum + Number(t.recoveredRevenue || 0), 0);

    const bucketCounts = {
      ALL: allTasks.length,
      FAILED_ORDER: allTasks.filter((t) => t.bucket === "FAILED_ORDER").length,
      PENDING_CONFIRMATION: allTasks.filter(
        (t) => t.bucket === "PENDING_CONFIRMATION"
      ).length,
      CONFIRMED: allTasks.filter((t) => t.bucket === "CONFIRMED").length,
      HOLD: allTasks.filter((t) => t.bucket === "HOLD").length,
      CANCELLED: allTasks.filter((t) => t.bucket === "CANCELLED").length,
      FAKE: allTasks.filter((t) => t.bucket === "FAKE").length,
      REPEAT_REFILL: allTasks.filter((t) => t.bucket === "REPEAT_REFILL").length,
      VIP_HIGH_VALUE: allTasks.filter((t) => t.bucket === "VIP_HIGH_VALUE")
        .length,
    };

    // same IP + same device as another order -> likely a duplicate order
    let duplicates = new Map();
    try {
      duplicates = await findDuplicateOrders([...new Set(tasks.map((t) => t.orderId).filter(Boolean))]);
    } catch (dupErr) {
      console.warn("Duplicate order check failed:", dupErr.message);
    }
    // paid / advance / due of the linked orders
    const orderIds = [...new Set(tasks.map((t) => t.orderId).filter(Boolean))];
    const payments = new Map();
    if (orderIds.length) {
      const rows = await prisma.onlineOrder.findMany({
        where: { id: { in: orderIds } },
        select: { id: true, totalAmount: true, shippingCost: true, discount: true, voucher_promo: true, grandTotal: true, paidAmount: true, orderItems: { select: { lineTotal: true } }, dueAmount: true, paymentStatus: true, advanceAmount: true, advanceMethod: true, advanceReference: true, status: true, shipment: { select: { status: true } }, shippingAddress: { select: { recipientName: true, phoneNumber: true, address: true, upazila: true, district: true } } },
      });
      for (const r of rows) {
        payments.set(r.id, {
          totalAmount: Number(r.totalAmount || 0),
          shippingCost: r.shippingCost === null ? null : Number(r.shippingCost),
          discount: Number(r.discount || 0),
          grandTotal: Number(r.grandTotal || 0),
          // what the products cost after their own discounts (the confirm total starts here)
          itemsNet: itemsNet(r),
          paidAmount: Number(r.paidAmount || 0),
          dueAmount: Number(r.dueAmount ?? r.grandTotal ?? 0),
          paymentStatus: r.paymentStatus,
          advanceAmount: Number(r.advanceAmount || 0),
          advanceMethod: r.advanceMethod,
          advanceReference: r.advanceReference,
          // delivery name / mobile / address of the order (Customer Details box in Manage)
          address: r.shippingAddress || null,
          // the order's own status (Update Status in Manage) and whether the courier controls it
          orderStatus: r.status,
          withCourier: Boolean(r.shipment) || ["InCourier", "Shipped"].includes(r.status),
        });
      }
    }
    const tasksWithDuplicates = tasks.map((t) => ({
      ...t,
      ...(t.orderId && duplicates.has(t.orderId) ? { duplicateOrders: duplicates.get(t.orderId) } : {}),
      ...(t.orderId && payments.has(t.orderId) ? { orderPayment: payments.get(t.orderId) } : {}),
    }));

    return res.json({
      success: true,
      tasks: tasksWithDuplicates,
      kpis: {
        todayScheduled,
        overdue,
        convertedToday,
        recoveredRevenue,
        totalActive: activeTasks.length,
        dueSoonCount,
      },
      bucketCounts,
      cycleDays: await getCycleDays(),
      distribution: { mode: access.mode, restricted: access.restricted, canAssign: access.canAssign },
    });
  } catch (error) {
    console.error("getFollowUps error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Follow Up cycle: days after delivery before a Delivered order shows in the Follow Up tab (client sets it)
const CYCLE_MIN = 1, CYCLE_MAX = 365;
const getCycleDays = async () => {
    const row = await prisma.storeSetting.findUnique({ where: { id: 1 }, select: { followUpCycleDays: true } });
    const n = Number(row?.followUpCycleDays);
    return Number.isInteger(n) && n >= CYCLE_MIN && n <= CYCLE_MAX ? n : 30;
};
// When the order counts as delivered (courier delivery time, else the order's last change)
const deliveredAt = (ord) => new Date(
    (ord.shipment?.status === "Delivered" && ord.shipment.updatedAt) || ord.updatedAt || ord.orderDate || ord.createdAt
);

// POST /api/follow-ups/sync — Auto-Sync Rules from Orders Table
const performFollowUpSync = async () => {
    let createdCount = 0;
    let movedCount = 0;
    const now = new Date();
    const cycleDays = await getCycleDays();
    // name kept from the old fixed 30 days: it is now "cycleDays ago"
    const thirtyDaysAgo = new Date(now.getTime() - cycleDays * 24 * 60 * 60 * 1000);
    const orderInclude = {
      customer: true,
      shippingAddress: true,
      orderItems: { include: { product: true } },
      shipment: { select: { status: true, updatedAt: true } },
    };

    // Recent orders + every Delivered order that crossed the 30-day mark and is
    // not yet in the Repeat bucket (so older orders are never missed).
    const alreadyRepeat = await prisma.followUpTask.findMany({
      where: { bucket: "REPEAT_REFILL", orderId: { not: null } },
      select: { orderId: true },
    });
    const [recentOrders, repeatDue] = await Promise.all([
      prisma.onlineOrder.findMany({ include: orderInclude, orderBy: { createdAt: "desc" }, take: 150 }),
      prisma.onlineOrder.findMany({
        where: {
          status: "Delivered",
          updatedAt: { lte: thirtyDaysAgo },
          id: { notIn: alreadyRepeat.map((t) => t.orderId) },
        },
        include: orderInclude,
        take: 500,
      }),
    ]);
    const seen = new Set();
    const orders = [...recentOrders, ...repeatDue].filter((o) => (seen.has(o.id) ? false : seen.add(o.id)));

    for (const ord of orders) {
      // POS counter sales are walk-in customers on the shop's own phone: nobody to call
      if (ord.orderSource === "POS") continue;
      const addr = ord.shippingAddress || {};
      const phone = ord.customer?.phone || addr.phoneNumber || addr.phone || "N/A";
      const name = ord.customer?.fullName || addr.recipientName || addr.fullName || "Customer";
      const email = ord.customer?.email || addr.email || null;
      const items = (ord.orderItems || []).map((it) => ({
        productId: it.productId,
        productName: it.product?.productName || "Item",
        sku: it.product?.sku || "",
        quantity: it.quantity,
        price: Number(it.unitPrice || it.product?.price || 0),
        image: it.product?.images?.[0] || "",
      }));

      let bucket = null;
      let followUpType = null;
      let taskStatus = "Pending";
      let recoveredRev = 0;

      if (ord.status === "Pending") {
        bucket = "PENDING_CONFIRMATION";
        followUpType = "Order Confirmation";
      } else if (ord.status === "Confirmed") {
        bucket = "CONFIRMED";
        followUpType = "Confirmed Order";
        taskStatus = "Converted";
        recoveredRev = Number(ord.grandTotal || 0);
      } else if (["Cancelled", "Returned"].includes(ord.status)) {
        bucket = "CANCELLED";
        // refused at the door (came back from the courier) vs cancelled before shipping
        followUpType = ord.shipment ? "Courier Return" : "Cancelled Order";
      } else if (ord.status === "Fake") {
        // kept for the record only: archived, so it never sits in anyone's call list
        bucket = "FAKE";
        followUpType = "Fake Order";
        taskStatus = "Archived";
      } else if (ord.status === "Trash") {
        await prisma.followUpTask.updateMany({
          where: { orderId: ord.id, status: { notIn: ["Converted", "Archived"] } },
          data: { status: "Archived" },
        });
        continue;
      } else if (ord.status === "Hold" && !(ord.shipment && !["Cancelled", "Returned"].includes(ord.shipment.status))) {
        // the customer will take it later: kept aside, called again on the chosen day
        bucket = "HOLD";
        followUpType = "On Hold";
        taskStatus = "On Hold";
      } else if (ord.status === "Delivered" && deliveredAt(ord) <= thirtyDaysAgo) {
        bucket = "REPEAT_REFILL";
        followUpType = "Repeat Sales";
      } else if (Number(ord.grandTotal || 0) >= 20000) {
        bucket = "VIP_HIGH_VALUE";
        followUpType = "VIP Follow-up";
      }

      // Order went ahead (e.g. dispatched straight from Pending): a call agent
      // must not keep a "confirm this order" task for a parcel already moving.
      const courierHold = ord.status === "Hold" && ord.shipment && !["Cancelled", "Returned"].includes(ord.shipment.status);
      if (["Processing", "ReadyToShip", "InCourier", "Shipped", "ShipLater"].includes(ord.status) || courierHold) {
        const stale = await prisma.followUpTask.findFirst({
          where: { orderId: ord.id, bucket: { in: ["PENDING_CONFIRMATION", "HOLD"] } },
          select: { id: true },
        });
        if (stale) {
          await prisma.followUpTask.update({
            where: { id: stale.id },
            data: {
              bucket: "CONFIRMED",
              followUpType: "Confirmed Order",
              status: "Converted",
              recoveredRevenue: Number(ord.grandTotal || 0),
            },
          });
        }
      }

      if (!bucket) continue;

      const exists = await prisma.followUpTask.findFirst({
        where: { orderId: ord.id },
      });

      if (exists && exists.status !== "Converted" && exists.status !== "Archived") {
        // keep the history badge current (the customer may have ordered again since)
        const fresh = await computeCustomerMetrics(phone, ord.customerId);
        if (fresh.badge !== exists.customerHistoryBadge || fresh.successRate !== exists.deliverySuccessRate) {
          await prisma.followUpTask.update({
            where: { id: exists.id },
            data: { customerHistoryBadge: fresh.badge, deliverySuccessRate: fresh.successRate },
          });
        }
      }

      if (!exists) {
        const { badge, successRate } = await computeCustomerMetrics(
          phone,
          ord.customerId
        );
        await prisma.followUpTask.create({
          data: {
            taskCode: `FU-${ord.id}-${bucket.slice(0, 3)}`,
            bucket,
            followUpType,
            customerId: ord.customerId || null,
            customerName: name,
            customerPhone: phone,
            customerEmail: email,
            customerHistoryBadge: badge,
            deliverySuccessRate: successRate,
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            cartItems: items,
            totalAmount: Number(ord.grandTotal || 0),
            orderDate: ord.orderDate || ord.createdAt,
            assignedAgentId: null,
            assignedAgentName: null,
            status: taskStatus,
            recoveredRevenue: recoveredRev,
            nextFollowUpAt: now,
          },
        });
        createdCount++;
      } else if (exists.bucket !== bucket) {
        const isRepeatCampaign = bucket === "REPEAT_REFILL";
        await prisma.followUpTask.update({
          where: { id: exists.id },
          data: {
            bucket,
            followUpType,
            status: isRepeatCampaign
              ? "Pending"
              : ["Converted", "Archived", "On Hold"].includes(taskStatus) ? taskStatus
              // marked Fake by mistake, or put back to Pending after a confirm / hold: it needs a call again
              : exists.bucket === "FAKE" || ["Converted", "Archived", "On Hold"].includes(exists.status) ? "Pending" : exists.status,
            recoveredRevenue:
              recoveredRev > 0 ? recoveredRev : exists.recoveredRevenue,
            // A repeat campaign is a fresh call: the agent of the first order no longer
            // handles it, the next agent who opens it is claimed as "Handled by"
            ...(isRepeatCampaign ? { attemptCount: 0, nextFollowUpAt: now, assignedAgentId: null, assignedAgentName: null } : {}),
          },
        });
        movedCount++;
      }
    }

    // AUTO mode: share the new orders out right away
    await distribution.autoDistribute({ force: true });
    return { createdCount, movedCount };
};
exports.performFollowUpSync = performFollowUpSync;
exports.computeCustomerMetrics = computeCustomerMetrics;

exports.syncFollowUps = async (req, res) => {
  try {
    const { createdCount, movedCount } = await performFollowUpSync();
    return res.json({
      success: true,
      message: `Synced: ${createdCount} new, ${movedCount} moved to a new tab`,
      createdCount,
      movedCount,
    });
  } catch (error) {
    console.error("syncFollowUps error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/follow-ups/:id/claim — Auto-set Handled By Agent when an agent opens/clicks the task
exports.claimFollowUpTask = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await prisma.followUpTask.findUnique({
      where: { id },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: "Follow-up task not found" });
    }

    if (await blockOthersTask(req, res, existing)) return;
    agentTime.openHandle(req.user, { taskId: id, source: "FOLLOW_UP" });

    // On Assign / Auto: orders are given out, opening one does not take it
    const { mode } = await distribution.readSettings();
    if (mode === "ON_CLICK" && !existing.assignedAgentId && req.user) {
      // kept in the task's history (and the Excel "Agent History"); not counted as a call
      await prisma.followUpLog.create({
        data: {
          followUpTaskId: id,
          agentId: req.user.id,
          agentName: req.user.name || req.user.email || "Agent",
          disposition: "Claimed",
          sourceBucket: existing.bucket,
          note: "Opened the task",
        },
      });
      const updated = await prisma.followUpTask.update({
        where: { id },
        data: {
          assignedAgentId: req.user.id,
          assignedAgentName: req.user.name || req.user.email || "Agent",
        },
        include: { logs: { orderBy: { createdAt: "desc" } } },
      });
      return res.json({ success: true, task: updated });
    }

    return res.json({ success: true, task: existing });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/follow-ups/:id/log — Log Call Disposition, Note & Auto-Archive Rule
exports.logFollowUpCall = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { disposition, note, nextFollowUpAt, status } = req.body;
    const agentName = req.user?.name || req.user?.email || "Sales Agent";
    const agentId = req.user?.id || null;

    const existing = await prisma.followUpTask.findUnique({ where: { id } });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: "Follow-up task not found" });
    }
    if (await blockOthersTask(req, res, existing)) return;

    const newAttemptCount = existing.attemptCount + 1;
    let nextStatus = status || existing.status;

    if (disposition === "Confirmed") {
      nextStatus = "Converted";
    } else if (disposition === "Not Interested") {
      nextStatus = "Archived";
    } else if (
      ["No Answer", "Phone Switched Off"].includes(disposition) &&
      newAttemptCount >= existing.maxAttempts
    ) {
      nextStatus = "Archived";
    } else if (disposition === "Busy - Call Back") {
      nextStatus = "Call Back Later";
    } else if (["No Answer", "Phone Switched Off"].includes(disposition)) {
      nextStatus = "No Answer";
    } else if (!status) {
      nextStatus = "Call Back Later";
    }

    const parsedNextDate = nextFollowUpAt ? new Date(nextFollowUpAt) : null;

    const log = await prisma.followUpLog.create({
      data: {
        followUpTaskId: id,
        agentId,
        agentName,
        disposition: disposition || "Other",
        sourceBucket: existing.bucket,
        amount: disposition === "Confirmed" ? Number(existing.totalAmount || 0) : null,
        note: note || "",
        nextFollowUpAt: parsedNextDate,
      },
    });

    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        attemptCount: newAttemptCount,
        status: nextStatus,
        // whoever acted last handles the task now
        ...(await ownerAfterAction(existing, agentId, agentName)),
        lastContactedAt: new Date(),
        nextFollowUpAt: parsedNextDate || existing.nextFollowUpAt,
        notes: note || existing.notes,
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

    if (["Confirmed", "Not Interested"].includes(disposition)) {
      agentTime.closeHandle(req.user, { taskId: id, orderId: existing.orderId, toStatus: disposition });
    }
    return res.json({ success: true, task: updated, log });
  } catch (error) {
    console.error("logFollowUpCall error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/follow-ups/:id/assign
exports.assignFollowUpAgent = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { assignedAgentId, assignedAgentName } = req.body;
    const access = await distribution.accessFor(req.user);
    if (access.mode !== "ON_CLICK" && !access.canAssign) {
      return res.status(403).json({ success: false, message: "Only a manager can assign orders" });
    }

    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        assignedAgentId: assignedAgentId || null,
        assignedAgentName: assignedAgentName || null,
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

    return res.json({ success: true, task: updated });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/follow-ups/:id/convert — Direct Order Confirmation / Creation
exports.convertFollowUpToOrder = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const {
      specialDiscount = 0,
      freeDelivery = false,
      note = "",
      address = "Dhaka, Bangladesh",
      city = "Dhaka",
    } = req.body;
    // money the customer already paid (bKash/Nagad...); the courier collects the rest
    const advance = readAdvanceInput(req.body);

    const task = await prisma.followUpTask.findUnique({ where: { id } });
    if (!task) {
      return res
        .status(404)
        .json({ success: false, message: "Follow-up task not found" });
    }
    if (await blockOthersTask(req, res, task)) return;

    const agentName = req.user?.name || req.user?.email || "Sales Agent";
    const agentId = req.user?.id || null;
    let finalOrderId = task.orderId;
    let finalOrderNumber = task.orderNumber;
    let recoveredAmount = Number(task.totalAmount || 0);

    if (await isWithCourier(task.orderId)) {
      return res.status(409).json({ success: false, message: "This order was submitted to the courier — its status can not be changed." });
    }

    if (task.orderId) {
      const existingOrder = await prisma.onlineOrder.findUnique({
        where: { id: task.orderId },
        include: { orderItems: { select: { lineTotal: true } } },
      });
      if (existingOrder) {
        const specialVal = Math.max(0, Number(specialDiscount || 0));
        const shippingVal = freeDelivery
          ? 0
          : Number(existingOrder.shippingCost ?? 80);
        // products keep their own discount; the special discount comes on top of it
        const net = itemsNet(existingOrder);
        const productDiscount = Math.max(0, Number(existingOrder.totalAmount || 0) - net - Number(existingOrder.voucher_promo || 0));
        const discountVal = productDiscount + specialVal;
        const newGrand = Math.max(0, net + shippingVal - specialVal);
        const confirmFields = await confirmStamp(req, existingOrder, "Confirmed", "FOLLOW_UP", agentName);
        await prisma.$transaction(async (tx) => {
          const confirmed = await tx.onlineOrder.update({
            where: { id: existingOrder.id },
            data: {
              ...confirmFields,
              status: "Confirmed",
              discount: discountVal,
              shippingCost: shippingVal,
              grandTotal: newGrand,
              dueAmount: Math.max(0, newGrand - Number(existingOrder.paidAmount || 0)),
            },
          });
          if (advance) await applyOrderAdvance(tx, confirmed, advance, agentName);
        });
        recoveredAmount = newGrand;
        finalOrderNumber = existingOrder.orderNumber;
      }
    } else {
      const items = Array.isArray(task.cartItems) ? task.cartItems : [];
      const totalAmount =
        items.reduce(
          (s, it) =>
            s + Number(it.price || it.unitPrice || 0) * Number(it.quantity || 1),
          0
        ) || Number(task.totalAmount || 0);
      const shippingCost = freeDelivery ? 0 : 80;
      const discount = Number(specialDiscount || 0);
      const grandTotal = Math.max(0, totalAmount + shippingCost - discount);
      if (advance && !advance.fullPaid && advance.amount > grandTotal) {
        return res.status(400).json({ success: false, message: `Advance (৳${advance.amount}) is more than the order total (৳${grandTotal})` });
      }

      let customer = null;
      if (task.customerId) {
        customer = await prisma.customer.findUnique({
          where: { id: task.customerId },
        });
      }
      if (!customer) {
        customer = await prisma.customer.findFirst({
          where: { phone: task.customerPhone },
        });
      }
      if (!customer) {
        customer = await prisma.customer.create({
          data: {
            customerCode: `CUST-${Date.now().toString().slice(-5)}`,
            fullName: task.customerName,
            phone: task.customerPhone,
            email: task.customerEmail || null,
            status: true,
          },
        });
      }

      const custAddr = await prisma.customerAddress.create({
        data: {
          customerId: customer.id,
          recipientName: task.customerName,
          phoneNumber: task.customerPhone,
          address: address || "Dhaka, Bangladesh",
          upazila: "",
          district: "",
          division: "",
          city: city || "Dhaka",
          country: "Bangladesh",
        },
      });

      const orderNumber = `VG-FU-${Date.now().toString().slice(-5)}`;
      const createdOrder = await prisma.onlineOrder.create({
        data: {
          orderNumber,
          customerId: customer.id,
          shippingAddressId: custAddr.id,
          totalAmount,
          shippingCost,
          discount,
          grandTotal,
          dueAmount: grandTotal,
          paidAmount: 0,
          status: "Confirmed",
          confirmedAt: new Date(),
          confirmedBy: agentName,
          confirmedByAuthId: req.user?.id || null,
          confirmedVia: "FOLLOW_UP",
          // a checkout the customer left unfinished, recovered by a follow-up call
          orderSource: "INCOMPLETE",
          paymentStatus: "Unpaid",
          paymentMethod: "COD",
          note: `Converted from Follow-up ${task.taskCode}. ${note}`,
        },
      });

      for (const it of items) {
        if (it.productId) {
          const qty = Number(it.quantity || 1);
          const uPrice = Number(it.price || it.unitPrice || 0);
          await prisma.orderItem.create({
            data: {
              onlineOrderId: createdOrder.id,
              productId: Number(it.productId),
              quantity: qty,
              unitPrice: uPrice,
              lineTotal: uPrice * qty,
            },
          });
        }
      }

      if (advance) await applyOrderAdvance(prisma, createdOrder, advance, agentName);

      finalOrderId = createdOrder.id;
      finalOrderNumber = createdOrder.orderNumber;
      recoveredAmount = grandTotal;
    }

    const payment = finalOrderId
      ? await prisma.onlineOrder.findUnique({
          where: { id: finalOrderId },
          select: { grandTotal: true, paidAmount: true, dueAmount: true, paymentStatus: true, advanceAmount: true, advanceMethod: true, advanceReference: true },
        })
      : null;
    const advancePaid = Number(payment?.advanceAmount || 0);
    const advanceNote = advancePaid > 0
      ? ` Advance: ৳${advancePaid}${payment.advanceMethod ? ` (${payment.advanceMethod}${payment.advanceReference ? ` ${payment.advanceReference}` : ""})` : ""}, ${Number(payment.dueAmount || 0) <= 0 ? "Full Paid" : `COD due ৳${Number(payment.dueAmount || 0)}`}.`
      : "";

    await prisma.followUpLog.create({
      data: {
        followUpTaskId: id,
        agentId,
        agentName,
        disposition: "Confirmed",
        sourceBucket: task.bucket,
        amount: Number(recoveredAmount || 0),
        note: `Order confirmed (Discount: ৳${specialDiscount}, Free Delivery: ${
          freeDelivery ? "Yes" : "No"
        }).${advanceNote} ${note}`,
      },
    });

    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        bucket: "CONFIRMED",
        followUpType: "Confirmed Order",
        status: "Converted",
        orderId: finalOrderId,
        orderNumber: finalOrderNumber,
        convertedOrderId: finalOrderId,
        recoveredRevenue: recoveredAmount,
        ...(await ownerAfterAction(task, agentId, agentName)),
        lastContactedAt: new Date(),
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

    agentTime.closeHandle(req.user, { taskId: task.id, orderId: task.orderId || finalOrderId, toStatus: "Confirmed" });
    return res.json({
      success: true,
      message: "Follow-up converted to Confirmed Order!",
      task: updated,
      orderId: finalOrderId,
      recoveredRevenue: recoveredAmount,
      payment,
    });
  } catch (error) {
    console.error("convertFollowUpToOrder error:", error);
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

// POST /api/follow-ups/:id/cancel — Cancel Order / Move to Cancelled tab
exports.cancelFollowUpOrder = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { note = "" } = req.body || {};

    const task = await prisma.followUpTask.findUnique({ where: { id } });
    if (!task) {
      return res
        .status(404)
        .json({ success: false, message: "Follow-up task not found" });
    }
    if (await blockOthersTask(req, res, task)) return;

    const agentName = req.user?.name || req.user?.email || "Sales Agent";
    const agentId = req.user?.id || null;

    if (await isWithCourier(task.orderId)) {
      return res.status(409).json({ success: false, message: "This order was submitted to the courier — its status can not be changed." });
    }

    if (task.orderId) {
      await prisma.$transaction(async (tx) => {
        const ord = await tx.onlineOrder.findUnique({ where: { id: task.orderId }, select: { status: true } });
        // Return the items to stock exactly once (same as cancelling from Online Orders)
        if (ord && !["Cancelled", "Returned"].includes(ord.status)) {
          await restoreOrderStockInTransaction(tx, task.orderId);
        }
        await tx.onlineOrder.update({
          where: { id: task.orderId },
          data: { status: "Cancelled" },
        });
      });
    }

    await prisma.followUpLog.create({
      data: {
        followUpTaskId: id,
        agentId,
        agentName,
        disposition: "Cancelled",
        sourceBucket: task.bucket,
        note: note || "Cancelled by agent during follow-up",
      },
    });

    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        bucket: "CANCELLED",
        followUpType: "Cancelled Order",
        status: "Not Interested",
        ...(await ownerAfterAction(task, agentId, agentName)),
        lastContactedAt: new Date(),
        notes: note || task.notes,
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

    agentTime.closeHandle(req.user, { taskId: id, orderId: task.orderId, toStatus: "Cancelled" });
    return res.json({
      success: true,
      message: "Order cancelled and moved to Cancelled tab",
      task: updated,
    });
  } catch (error) {
    console.error("cancelFollowUpOrder error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/follow-ups/:id/fake — Mark the order Fake and move the task to the Fake tab.
// Stock is left as it is, the same as setting Fake from Online Orders.
exports.markFollowUpFake = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { note = "" } = req.body || {};

    const task = await prisma.followUpTask.findUnique({ where: { id } });
    if (!task) {
      return res.status(404).json({ success: false, message: "Follow-up task not found" });
    }
    if (await blockOthersTask(req, res, task)) return;
    if (await isWithCourier(task.orderId)) {
      return res.status(409).json({ success: false, message: "This order was submitted to the courier — its status can not be changed." });
    }

    const agentName = req.user?.name || req.user?.email || "Sales Agent";
    const agentId = req.user?.id || null;

    if (task.orderId) {
      await prisma.onlineOrder.update({ where: { id: task.orderId }, data: { status: "Fake" } });
    }

    await prisma.followUpLog.create({
      data: {
        followUpTaskId: id,
        agentId,
        agentName,
        disposition: "Fake",
        sourceBucket: task.bucket,
        note: note || "Marked fake by agent during follow-up",
      },
    });

    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        bucket: "FAKE",
        followUpType: "Fake Order",
        status: "Archived",
        ...(await ownerAfterAction(task, agentId, agentName)),
        lastContactedAt: new Date(),
        notes: note || task.notes,
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

    agentTime.closeHandle(req.user, { taskId: id, orderId: task.orderId, toStatus: "Fake" });
    return res.json({ success: true, message: "Marked as fake and moved to the Fake tab", task: updated });
  } catch (error) {
    console.error("markFollowUpFake error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/follow-ups/:id/move — put a task back to Pending, or on Hold (optional day to call again).
// A task with an order follows the order: the order's status is changed first (Online Orders update,
// which also handles stock), then this records it on the task with the agent's note.
const MOVE_TO = { Pending: "Pending", Hold: "Hold" };
exports.moveFollowUpTask = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status, note = "" } = req.body || {};
    const target = MOVE_TO[status];
    if (!target) return res.status(400).json({ success: false, message: "Status must be Pending or Hold" });

    let holdUntil;
    if (target === "Hold") {
      if (req.body.holdUntil) {
        const d = new Date(req.body.holdUntil);
        if (Number.isNaN(d.getTime())) return res.status(400).json({ success: false, message: "Invalid call-back date" });
        holdUntil = d;
      } else holdUntil = null; // no day chosen: stays on hold until someone opens it
    }

    const task = await prisma.followUpTask.findUnique({ where: { id } });
    if (!task) return res.status(404).json({ success: false, message: "Follow-up task not found" });
    if (await blockOthersTask(req, res, task)) return;

    let order = { status: target, grandTotal: task.totalAmount };
    if (task.orderId) {
      const ord = await prisma.onlineOrder.findUnique({ where: { id: task.orderId }, select: { id: true, status: true, grandTotal: true } });
      if (ord) {
        if (await isWithCourier(task.orderId)) {
          return res.status(409).json({ success: false, message: "This order was submitted to the courier — its status can not be changed." });
        }
        if (ord.status !== target) {
          return res.status(409).json({ success: false, message: `Change the order to ${target} first` });
        }
        order = ord;
      }
    }

    const agentName = req.user?.name || req.user?.email || "Sales Agent";
    const agentId = req.user?.id || null;
    const data = taskFieldsForOrder(order, task, { withCourier: false, holdUntil });

    await prisma.followUpLog.create({
      data: {
        followUpTaskId: id,
        agentId,
        agentName,
        disposition: target === "Hold" ? "On Hold" : "Moved to Pending",
        sourceBucket: task.bucket,
        note: String(note || "").slice(0, 1000) || null,
        nextFollowUpAt: target === "Hold" ? holdUntil : null,
      },
    });
    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        ...data,
        ...(await ownerAfterAction(task, agentId, agentName)),
        lastContactedAt: new Date(),
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });
    return res.json({ success: true, message: target === "Hold" ? "Moved to Hold" : "Moved to Pending", task: updated });
  } catch (error) {
    console.error("moveFollowUpTask error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/follow-ups/:id/status
exports.updateFollowUpStatus = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;
    const current = await prisma.followUpTask.findUnique({ where: { id }, select: { id: true, assignedAgentId: true } });
    if (!current) return res.status(404).json({ success: false, message: "Follow-up task not found" });
    if (await blockOthersTask(req, res, current)) return;
    const updated = await prisma.followUpTask.update({
      where: { id },
      data: { status },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });
    return res.json({ success: true, task: updated });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------------------------------------------------------------- agent performance
// What each agent did in Follow-up: calls logged, orders confirmed (and from which tab),
// cancellations, revenue. all_orders.performance_all sees every agent;
// all_orders.performance_own sees only the signed-in agent.

const PERF_ALL = "all_orders.performance_all";
const PERF_OWN = "all_orders.performance_own";
const OPEN_STATUSES = ["Pending", "No Answer", "Call Back Later", "On Hold"];
const NO_ANSWER = ["No Answer", "Phone Switched Off"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function permissionsOf(user) {
  if (!user?.id) return { admin: null, slugs: new Set() };
  const email = String(user.email || "").toLowerCase();
  const admin = await prisma.adminUser.findFirst({
    where: { OR: [{ authId: user.id }, ...(email ? [{ email: { equals: email, mode: "insensitive" } }] : [])] },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  const slugs = new Set((admin?.role?.permissions || []).map((p) => p.permission.slug));
  return { admin, slugs };
}

// Tab the task was in when the agent acted. Older logs did not record it: the task's
// current tab still tells, unless the action itself moved it to Confirmed / Cancelled.
const sourceOf = (log) =>
  log.sourceBucket ||
  (log.followUpTask && !["CONFIRMED", "CANCELLED"].includes(log.followUpTask.bucket) ? log.followUpTask.bucket : "UNKNOWN");

const outcomeOf = (d) => {
  if (d === "Confirmed") return "confirmed";
  if (d === "Cancelled") return "cancelled";
  if (d === "Not Interested") return "notInterested";
  if (NO_ANSWER.includes(d)) return "noAnswer";
  if (d === "Busy - Call Back") return "callBack";
  return "other";
};

// What became of a confirmed order: the courier's status when it was booked, else the order's
const DELIVERY_KEYS = ["delivered", "partial", "returned", "cancelled", "inCourier", "notShipped"];
function deliveryOf(order) {
  if (!order) return "notShipped";
  const sh = order.shipment?.status;
  if (sh) {
    if (sh === "Delivered") return "delivered";
    if (sh === "PartialDelivered") return "partial";
    if (sh === "Returned") return "returned";
    if (sh === "Cancelled") return "cancelled";
    return "inCourier"; // Pending, InReview, Dispatched, InTransit, Hold
  }
  const st = order.status;
  if (st === "Delivered") return "delivered";
  if (st === "Returned") return "returned";
  if (["Cancelled", "Lost", "Missing"].includes(st)) return "cancelled";
  if (["InCourier", "Shipped"].includes(st)) return "inCourier";
  return "notShipped";
}
const emptyDelivery = () => ({ ...Object.fromEntries(DELIVERY_KEYS.map((k) => [k, 0])), deliveredAmount: 0, successRate: null });
const finishDelivery = (d) => {
  const finished = d.delivered + d.partial + d.returned;
  d.successRate = finished ? Math.round(((d.delivered + d.partial) / finished) * 1000) / 10 : null;
  d.deliveredAmount = Math.round(d.deliveredAmount * 100) / 100;
  return d;
};

// taskId -> { status key, order status, courier status, amount } for confirmed tasks
// How long each action took: the agent's timer (order opened → status changed) that closed with this log line.
// Only actions that change the status have one; older lines from before tracking started have none.
async function handleTimesFor(groups) {
  const out = new Map();
  const entries = groups.flatMap((g) => g.entries.map((e) => ({ e, g })));
  if (!entries.length) return out;
  const agentIds = [...new Set(groups.map((g) => g.agentId).filter(Boolean))];
  const orderIds = [...new Set(groups.map((g) => g.task?.orderId).filter(Boolean))];
  const taskIds = [...new Set(groups.map((g) => g.task?.id).filter(Boolean))];
  const times = entries.map(({ e }) => new Date(e.createdAt).getTime());
  const rows = await prisma.orderHandleTime.findMany({
    where: {
      authId: { in: agentIds },
      closedAt: { gte: new Date(Math.min(...times) - 5 * 60000), lte: new Date(Math.max(...times) + 5 * 60000) },
      OR: [...(orderIds.length ? [{ orderId: { in: orderIds } }] : []), ...(taskIds.length ? [{ taskId: { in: taskIds } }] : [])],
    },
    select: { id: true, authId: true, orderId: true, taskId: true, openedAt: true, closedAt: true, seconds: true, source: true, fromStatus: true, toStatus: true },
  });
  const used = new Set();
  for (const { e, g } of entries) {
    const at = new Date(e.createdAt).getTime();
    let best = null;
    for (const r of rows) {
      if (used.has(r.id) || r.authId !== g.agentId) continue;
      if (!((g.task?.orderId && r.orderId === g.task.orderId) || r.taskId === g.task?.id)) continue;
      const gap = Math.abs(new Date(r.closedAt).getTime() - at);
      if (gap <= 2 * 60000 && (!best || gap < best.gap)) best = { r, gap };
    }
    if (best) {
      used.add(best.r.id);
      out.set(e.id, { seconds: best.r.seconds, openedAt: best.r.openedAt, closedAt: best.r.closedAt, source: best.r.source, fromStatus: best.r.fromStatus, toStatus: best.r.toStatus });
    }
  }
  return out;
}

async function deliveryByTask(taskIds) {
  const map = new Map();
  if (!taskIds.length) return map;
  const tasks = await prisma.followUpTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, orderId: true, convertedOrderId: true } });
  const orderIds = [...new Set(tasks.map((t) => t.convertedOrderId || t.orderId).filter(Boolean))];
  const orders = orderIds.length
    ? await prisma.onlineOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, status: true, grandTotal: true, shipment: { select: { status: true } } } })
    : [];
  const byId = new Map(orders.map((o) => [o.id, o]));
  for (const t of tasks) {
    const o = byId.get(t.convertedOrderId || t.orderId);
    map.set(t.id, { key: deliveryOf(o), orderStatus: o?.status || null, courierStatus: o?.shipment?.status || null, amount: Number(o?.grandTotal || 0) });
  }
  return map;
}

// Admin's pick of who counts as an agent on Agent Performance (authIds). Empty = everyone with follow-up access.
async function pickedAgents() {
  const s = await prisma.storeSetting.findUnique({ where: { id: 1 }, select: { performanceAgents: true } }).catch(() => null);
  return Array.isArray(s?.performanceAgents) ? s.performanceAgents.map(String) : [];
}

const EMPTY_TIME = { activeMinutes: 0, activeDays: 0, firstSeenAt: null, lastSeenAt: null, handled: 0, handleAvg: null, confirmHandleAvg: null, cancelHandleAvg: null, leadConfirmed: 0, leadToConfirmAvg: null };
// average of averages, weighted by how many each one stands for
const weighted = (rows, avgKey, countKey) => {
  let n = 0, t = 0;
  for (const r of rows) if (r[avgKey] != null && r[countKey]) { n += r[countKey]; t += r[avgKey] * r[countKey]; }
  return n ? Math.round(t / n) : null;
};

const emptyStats = (agentId, agentName) => ({
  agentId, agentName,
  actions: 0, tasks: 0, confirmed: 0, cancelled: 0, notInterested: 0, noAnswer: 0, callBack: 0, other: 0,
  revenue: 0, conversionRate: 0, confirmedBySource: {}, openTasks: 0, overdueTasks: 0, lastActivityAt: null,
});

// GET /api/follow-ups/performance?start=YYYY-MM-DD&end=YYYY-MM-DD&agentId=&outcome=&page=&limit=
exports.getAgentPerformance = async (req, res) => {
  try {
    const { admin, slugs } = await permissionsOf(req.user);
    const canAll = slugs.has(PERF_ALL);
    if (!canAll && !slugs.has(PERF_OWN)) {
      return res.status(403).json({ success: false, message: "You do not have permission to view agent performance" });
    }

    const { start = "", end = "", outcome = "all" } = req.query;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit) || 20));
    // own scope is always the signed-in agent, whatever is asked for
    const agentId = canAll ? (req.query.agentId && req.query.agentId !== "ALL" ? String(req.query.agentId) : null) : req.user.id;

    const createdAt = {};
    if (DAY.test(String(start))) createdAt.gte = new Date(`${start}T00:00:00.000+06:00`);
    if (DAY.test(String(end))) createdAt.lte = new Date(`${end}T23:59:59.999+06:00`);
    const inRange = createdAt.gte || createdAt.lte ? { createdAt } : {};
    const picked = canAll ? await pickedAgents() : [];
    const agentScope = agentId ? { agentId } : picked.length ? { agentId: { in: picked } } : { agentId: { not: null } };

    // "Claimed" (an agent opened the task) is history, not a call: left out of the numbers
    const logWhere = { ...inRange, ...agentScope, disposition: { not: "Claimed" } };

    const [logs, openTasks, admins] = await Promise.all([
      prisma.followUpLog.findMany({
        where: logWhere,
        select: {
          id: true, agentId: true, agentName: true, disposition: true, sourceBucket: true, amount: true,
          followUpTaskId: true, createdAt: true,
          followUpTask: { select: { bucket: true, recoveredRevenue: true, totalAmount: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.followUpTask.findMany({
        where: { status: { in: OPEN_STATUSES }, ...(agentId ? { assignedAgentId: agentId } : picked.length ? { assignedAgentId: { in: picked } } : { assignedAgentId: { not: null } }) },
        select: { assignedAgentId: true, assignedAgentName: true, nextFollowUpAt: true },
      }),
      canAll
        ? prisma.adminUser.findMany({
            where: picked.length
              ? { authId: { in: picked } }
              : { status: "Active", authId: { not: null }, role: { permissions: { some: { permission: { slug: "all_orders.view" } } } } },
            select: { authId: true, name: true },
          })
        : Promise.resolve(admin?.authId ? [{ authId: admin.authId, name: admin.name }] : []),
    ]);

    // ---- per agent
    const byAgent = new Map();
    const agentRow = (id, name) => {
      if (!byAgent.has(id)) byAgent.set(id, { ...emptyStats(id, name), _tasks: new Set(), _confirmed: new Map(), _cancelled: new Set() });
      const row = byAgent.get(id);
      if (name && (!row.agentName || row.agentName === "Agent")) row.agentName = name;
      return row;
    };
    for (const a of admins) if (!agentId || a.authId === agentId) agentRow(a.authId, a.name);
    if (!canAll && req.user?.id) agentRow(req.user.id, admin?.name || req.user.name || req.user.email);

    for (const log of logs) {
      const row = agentRow(log.agentId, log.agentName);
      row.actions++;
      row._tasks.add(log.followUpTaskId);
      row.lastActivityAt = log.createdAt;
      const kind = outcomeOf(log.disposition);
      if (kind === "confirmed") {
        // a task counts once, at its last confirmation in the range
        const amount = log.amount ?? Number(log.followUpTask?.recoveredRevenue || log.followUpTask?.totalAmount || 0);
        row._confirmed.set(log.followUpTaskId, { amount, source: sourceOf(log) });
      } else if (kind === "cancelled") {
        row._cancelled.add(log.followUpTaskId);
      } else {
        row[kind]++;
      }
    }
    for (const t of openTasks) {
      const row = agentRow(t.assignedAgentId, t.assignedAgentName);
      row.openTasks++;
      if (t.nextFollowUpAt && new Date(t.nextFollowUpAt) < new Date()) row.overdueTasks++;
    }

    const confirmedTaskIds = [...new Set([...byAgent.values()].flatMap((r) => [...r._confirmed.keys()]))];
    const delivery = await deliveryByTask(confirmedTaskIds);

    // active time, open -> status change, order placed -> confirmed
    const times = await agentTime.timeStats(
      { gte: createdAt.gte, lte: createdAt.lte, startDay: DAY.test(String(start)) ? start : null, endDay: DAY.test(String(end)) ? end : null },
      agentId ? [agentId] : picked.length ? picked : [...byAgent.keys()],
    );

    const agents = [...byAgent.values()].map((row) => {
      const del = emptyDelivery();
      for (const taskId of row._confirmed.keys()) {
        const d = delivery.get(taskId);
        if (!d) continue;
        del[d.key]++;
        if (d.key === "delivered") del.deliveredAmount += d.amount;
      }
      finishDelivery(del);
      const confirmedBySource = {};
      let revenue = 0;
      for (const c of row._confirmed.values()) {
        confirmedBySource[c.source] = (confirmedBySource[c.source] || 0) + 1;
        revenue += Number(c.amount) || 0;
      }
      const { _tasks, _confirmed, _cancelled, ...rest } = row;
      return {
        ...rest,
        agentName: rest.agentName || "Agent",
        tasks: _tasks.size,
        confirmed: _confirmed.size,
        cancelled: _cancelled.size,
        confirmedBySource,
        delivery: del,
        revenue: Math.round(revenue * 100) / 100,
        conversionRate: _tasks.size ? Math.round((_confirmed.size / _tasks.size) * 1000) / 10 : 0,
        time: times.get(rest.agentId) || EMPTY_TIME,
      };
    }).sort((a, b) => b.confirmed - a.confirmed || b.revenue - a.revenue || b.actions - a.actions || a.agentName.localeCompare(b.agentName));

    const sum = (k) => agents.reduce((s, a) => s + (Number(a[k]) || 0), 0);
    const confirmedBySource = {};
    for (const a of agents) for (const [k, v] of Object.entries(a.confirmedBySource)) confirmedBySource[k] = (confirmedBySource[k] || 0) + v;
    const totals = {
      agents: agents.filter((a) => a.actions > 0).length,
      actions: sum("actions"), tasks: sum("tasks"), confirmed: sum("confirmed"), cancelled: sum("cancelled"),
      notInterested: sum("notInterested"), noAnswer: sum("noAnswer"), callBack: sum("callBack"), other: sum("other"),
      revenue: Math.round(sum("revenue") * 100) / 100, openTasks: sum("openTasks"), overdueTasks: sum("overdueTasks"),
      confirmedBySource,
    };
    totals.conversionRate = totals.tasks ? Math.round((totals.confirmed / totals.tasks) * 1000) / 10 : 0;
    const totalDelivery = emptyDelivery();
    for (const a of agents) {
      for (const k of DELIVERY_KEYS) totalDelivery[k] += a.delivery[k];
      totalDelivery.deliveredAmount += a.delivery.deliveredAmount;
    }
    totals.delivery = finishDelivery(totalDelivery);
    const tl = agents.map((a) => a.time);
    totals.time = {
      activeMinutes: tl.reduce((s, t) => s + t.activeMinutes, 0),
      activeDays: tl.reduce((s, t) => s + t.activeDays, 0),
      handled: tl.reduce((s, t) => s + t.handled, 0),
      handleAvg: weighted(tl, "handleAvg", "handled"),
      leadConfirmed: tl.reduce((s, t) => s + t.leadConfirmed, 0),
      leadToConfirmAvg: weighted(tl, "leadToConfirmAvg", "leadConfirmed"),
    };

    // ---- activity list (what exactly was done), newest first
    const dispositionFilter = {
      confirmed: { disposition: "Confirmed" },
      cancelled: { disposition: "Cancelled" },
      notInterested: { disposition: "Not Interested" },
      noAnswer: { disposition: { in: NO_ANSWER } },
      callBack: { disposition: "Busy - Call Back" },
      other: { disposition: { notIn: ["Claimed", "Confirmed", "Cancelled", "Not Interested", "Busy - Call Back", ...NO_ANSWER] } },
    }[outcome] || {};
    const activityWhere = { ...logWhere, ...dispositionFilter };
    // One row per order per agent: the order details once, each action on its own line
    const activityLogs = await prisma.followUpLog.findMany({
      where: activityWhere,
      include: {
        followUpTask: {
          select: { id: true, taskCode: true, bucket: true, customerName: true, customerPhone: true, orderNumber: true, totalAmount: true, recoveredRevenue: true, status: true, orderId: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    const groups = new Map();
    for (const log of activityLogs) {
      const key = `${log.followUpTaskId}|${log.agentId}`;
      if (!groups.has(key)) {
        groups.set(key, { key, lastAt: log.createdAt, agentId: log.agentId, agentName: log.agentName, task: log.followUpTask, entries: [] });
      }
      const g = groups.get(key);
      g.entries.push({
        id: log.id,
        createdAt: log.createdAt,
        disposition: log.disposition,
        outcome: outcomeOf(log.disposition),
        amount:
          log.disposition === "Confirmed"
            ? log.amount ?? Number(log.followUpTask?.recoveredRevenue || log.followUpTask?.totalAmount || 0)
            : log.amount ?? null,
        note: log.note,
        _source: sourceOf(log),
        _taskId: log.followUpTaskId,
      });
    }
    const groupList = [...groups.values()];
    const activityTotal = groupList.length;
    const pageGroups = groupList.slice((page - 1) * limit, page * limit);
    const pageHandle = await handleTimesFor(pageGroups);
    const pageDelivery = await deliveryByTask([...new Set(pageGroups.flatMap((g) => g.entries.filter((e) => e.outcome === "confirmed").map((e) => e._taskId)))]);
    const activity = pageGroups.map((g) => {
      const entries = g.entries.reverse(); // oldest first inside the row
      // the tab the order was in when this agent first worked on it
      const source = entries.map((e) => e._source).find((x) => x !== "UNKNOWN") || "UNKNOWN";
      return {
        id: g.key,
        createdAt: g.lastAt,
        agentId: g.agentId,
        agentName: g.agentName,
        source,
        task: g.task,
        entries: entries.map(({ _source, _taskId, ...e }) => {
          const timed = { ...e, handle: pageHandle.get(e.id) || null };
          return e.outcome === "confirmed" ? { ...timed, delivery: pageDelivery.get(_taskId) || null } : timed;
        }),
      };
    });

    // everyone who can be picked in the agent filter (not narrowed by the current pick)
    let agentOptions = agents.map((a) => ({ agentId: a.agentId, agentName: a.agentName }));
    if (canAll) {
      const seen = await prisma.followUpLog.groupBy({ by: ["agentId", "agentName"], where: { agentId: { not: null } } });
      const opts = new Map(admins.map((a) => [a.authId, a.name]));
      for (const g of seen) if (!opts.has(g.agentId) && (!picked.length || picked.includes(g.agentId))) opts.set(g.agentId, g.agentName);
      agentOptions = [...opts].map(([id, name]) => ({ agentId: id, agentName: name || "Agent" })).sort((x, y) => x.agentName.localeCompare(y.agentName));
    }

    return res.json({
      success: true,
      scope: canAll ? "all" : "own",
      pickedAgents: picked,
      agentOptions,
      agentId,
      range: { start: createdAt.gte ? start : "", end: createdAt.lte ? end : "" },
      totals,
      agents,
      activity,
      pagination: { page, limit, total: activityTotal, totalPages: Math.max(1, Math.ceil(activityTotal / limit)) },
    });
  } catch (error) {
    console.error("getAgentPerformance error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};


// GET /api/follow-ups/performance/agents — staff who can be counted as agents, and the current pick
exports.getPerformanceAgents = async (req, res) => {
  try {
    const { slugs } = await permissionsOf(req.user);
    if (!slugs.has(PERF_ALL)) return res.status(403).json({ success: false, message: "Only someone who sees every agent can choose them" });
    const [users, picked] = await Promise.all([
      prisma.adminUser.findMany({
        where: { authId: { not: null } },
        select: { authId: true, name: true, email: true, status: true, role: { select: { name: true } } },
        orderBy: { name: "asc" },
      }),
      pickedAgents(),
    ]);
    return res.json({
      success: true,
      picked,
      users: users.map((u) => ({ authId: u.authId, name: u.name, email: u.email, active: u.status === "Active", role: u.role?.name || "" })),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/follow-ups/performance/agents { authIds: [] } — empty list = everyone with follow-up access
exports.savePerformanceAgents = async (req, res) => {
  try {
    const { slugs } = await permissionsOf(req.user);
    if (!slugs.has(PERF_ALL)) return res.status(403).json({ success: false, message: "Only someone who sees every agent can choose them" });
    const wanted = Array.isArray(req.body?.authIds) ? [...new Set(req.body.authIds.map(String))] : null;
    if (!wanted) return res.status(400).json({ success: false, message: "authIds must be a list" });
    const known = await prisma.adminUser.findMany({ where: { authId: { in: wanted } }, select: { authId: true } });
    const authIds = known.map((k) => k.authId);
    await prisma.storeSetting.upsert({ where: { id: 1 }, update: { performanceAgents: authIds }, create: { id: 1, performanceAgents: authIds } });
    return res.json({ success: true, picked: authIds });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/follow-up/:id/customer { name, phone, address, upazila, district }
// Customer Details box in the Manage drawer. A task with an order changes the order's delivery
// details (same as Manage Order on Online Orders); a task without one (failed / abandoned
// checkout) changes the task's own name, mobile and address, which Confirm Order then uses.
const updateFollowUpCustomer = async (req, res) => {
  try {
    const o = require("./onlineOrderController");
    const v = o.readCustomerForm(req.body);
    const id = Number(req.params.id);
    const task = await prisma.followUpTask.findUnique({ where: { id } });
    if (!task) return res.status(404).json({ success: false, message: "Task not found" });
    if (await blockOthersTask(req, res, task)) return;

    if (task.orderId) {
      const r = await o.applyOrderCustomer(task.orderId, v);
      const updated = await prisma.followUpTask.findUnique({ where: { id } });
      return res.json({ success: true, message: o.customerSavedMessage(r), task: updated, address: r.order?.shippingAddress || null, phoneOnlyOnOrder: r.phoneOnlyOnOrder });
    }

    const area = [v.upazila, v.district].filter(Boolean).join(", ");
    const updated = await prisma.followUpTask.update({
      where: { id },
      data: { customerName: v.name, customerPhone: v.phone, notes: `Address: ${v.address}${area ? `, ${area}` : ""}` },
    });
    return res.json({ success: true, message: "Customer details updated", task: updated, address: null });
  } catch (error) {
    if (!error.status) console.error("Update follow-up customer error:", error);
    return res.status(error.status || 500).json({ success: false, message: error.message || "Could not update customer details" });
  }
};
module.exports.updateFollowUpCustomer = updateFollowUpCustomer;


// GET /api/follow-up/cycle -> { days }
module.exports.getFollowUpCycle = async (req, res) => {
  try {
    return res.json({ success: true, days: await getCycleDays() });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/follow-up/cycle { days }
// Saves the cycle, takes back untouched Follow Up tasks that are no longer old enough
// (when the cycle grows), then syncs so orders that are now old enough come in (when it shrinks).
module.exports.saveFollowUpCycle = async (req, res) => {
  try {
    const days = Number(req.body?.days);
    if (!Number.isInteger(days) || days < CYCLE_MIN || days > CYCLE_MAX) {
      return res.status(400).json({ success: false, message: `Days must be a whole number from ${CYCLE_MIN} to ${CYCLE_MAX}` });
    }
    await prisma.storeSetting.upsert({ where: { id: 1 }, update: { followUpCycleDays: days }, create: { id: 1, followUpCycleDays: days } });

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const waiting = await prisma.followUpTask.findMany({
      where: { bucket: "REPEAT_REFILL", status: "Pending", attemptCount: 0, orderId: { not: null } },
      select: { id: true, orderId: true },
    });
    let movedBack = 0;
    if (waiting.length) {
      const orders = await prisma.onlineOrder.findMany({
        where: { id: { in: waiting.map((t) => t.orderId) } },
        select: { id: true, grandTotal: true, updatedAt: true, orderDate: true, createdAt: true, shipment: { select: { status: true, updatedAt: true } } },
      });
      const tooNew = new Map(orders.filter((o) => deliveredAt(o) > cutoff).map((o) => [o.id, o]));
      for (const t of waiting) {
        const o = tooNew.get(t.orderId);
        if (!o) continue;
        // back to where a delivered order sits before its follow-up is due
        await prisma.followUpTask.update({
          where: { id: t.id },
          data: { bucket: "CONFIRMED", followUpType: "Confirmed Order", status: "Converted", recoveredRevenue: Number(o.grandTotal || 0) },
        });
        movedBack++;
      }
    }
    const sync = await performFollowUpSync();
    return res.json({ success: true, days, movedBack, added: sync?.createdCount ?? 0, moved: sync?.movedCount ?? 0 });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
