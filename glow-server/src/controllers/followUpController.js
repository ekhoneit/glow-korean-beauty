const { PrismaClient } = require("@prisma/client");
const prisma = require('../utils/db');
const { restoreOrderStockInTransaction } = require('./shipmentController');
const { cachedSummaries, normalizePhone } = require('../services/courier/fraudCheckService');

// An order that is with the courier is controlled by Steadfast/Pathao only
const isWithCourier = async (orderId) => {
  if (!orderId) return false;
  const sh = await prisma.shipment.findUnique({ where: { orderId }, select: { status: true } });
  return Boolean(sh && !["Cancelled", "Returned"].includes(sh.status));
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

    const where = {};
    if (bucket && bucket !== "ALL") where.bucket = bucket;
    if (status && status !== "ALL") where.status = status;
    if (agentId && agentId !== "ALL") where.assignedAgentId = agentId;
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
      CANCELLED: allTasks.filter((t) => t.bucket === "CANCELLED").length,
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
    const tasksWithDuplicates = tasks.map((t) =>
      t.orderId && duplicates.has(t.orderId) ? { ...t, duplicateOrders: duplicates.get(t.orderId) } : t
    );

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
    });
  } catch (error) {
    console.error("getFollowUps error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/follow-ups/sync — Auto-Sync Rules from Orders Table
const performFollowUpSync = async () => {
    let createdCount = 0;
    let movedCount = 0;
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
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
      } else if (
        ord.status === "Delivered" &&
        new Date(
          (ord.shipment?.status === "Delivered" && ord.shipment.updatedAt) ||
          ord.updatedAt || ord.orderDate || ord.createdAt
        ) <= thirtyDaysAgo
      ) {
        bucket = "REPEAT_REFILL";
        followUpType = "Repeat Sales";
      } else if (Number(ord.grandTotal || 0) >= 20000) {
        bucket = "VIP_HIGH_VALUE";
        followUpType = "VIP Follow-up";
      }

      // Order went ahead (e.g. dispatched straight from Pending): a call agent
      // must not keep a "confirm this order" task for a parcel already moving.
      if (["Processing", "ReadyToShip", "InCourier", "Shipped", "Hold", "ShipLater"].includes(ord.status)) {
        const stale = await prisma.followUpTask.findFirst({
          where: { orderId: ord.id, bucket: "PENDING_CONFIRMATION" },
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
              : taskStatus === "Converted" ? "Converted" : exists.status,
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

    if (!existing.assignedAgentId && req.user) {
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
        note: note || "",
        nextFollowUpAt: parsedNextDate,
      },
    });

    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        attemptCount: newAttemptCount,
        status: nextStatus,
        assignedAgentId: existing.assignedAgentId || agentId,
        assignedAgentName: existing.assignedAgentName || agentName,
        lastContactedAt: new Date(),
        nextFollowUpAt: parsedNextDate || existing.nextFollowUpAt,
        notes: note || existing.notes,
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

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

    const task = await prisma.followUpTask.findUnique({ where: { id } });
    if (!task) {
      return res
        .status(404)
        .json({ success: false, message: "Follow-up task not found" });
    }

    const agentName = req.user?.name || req.user?.email || "Sales Agent";
    const agentId = req.user?.id || null;
    let finalOrderId = task.orderId;
    let finalOrderNumber = task.orderNumber;
    let recoveredAmount = Number(task.totalAmount || 0);

    if (await isWithCourier(task.orderId)) {
      return res.status(409).json({ success: false, message: "This order is already with the courier — its status updates automatically." });
    }

    if (task.orderId) {
      const existingOrder = await prisma.onlineOrder.findUnique({
        where: { id: task.orderId },
      });
      if (existingOrder) {
        const discountVal = Number(specialDiscount || 0);
        const shippingVal = freeDelivery
          ? 0
          : Number(existingOrder.shippingCost || 80);
        const newGrand = Math.max(
          0,
          Number(existingOrder.totalAmount || existingOrder.grandTotal) +
            shippingVal -
            discountVal
        );
        await prisma.onlineOrder.update({
          where: { id: existingOrder.id },
          data: {
            status: "Confirmed",
            discount: discountVal,
            shippingCost: shippingVal,
            grandTotal: newGrand,
            dueAmount: Math.max(0, newGrand - Number(existingOrder.paidAmount || 0)),
          },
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

      finalOrderId = createdOrder.id;
      finalOrderNumber = createdOrder.orderNumber;
      recoveredAmount = grandTotal;
    }

    await prisma.followUpLog.create({
      data: {
        followUpTaskId: id,
        agentId,
        agentName,
        disposition: "Confirmed",
        note: `Order confirmed (Discount: ৳${specialDiscount}, Free Delivery: ${
          freeDelivery ? "Yes" : "No"
        }). ${note}`,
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
        assignedAgentId: task.assignedAgentId || agentId,
        assignedAgentName: task.assignedAgentName || agentName,
        lastContactedAt: new Date(),
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

    return res.json({
      success: true,
      message: "Follow-up converted to Confirmed Order!",
      task: updated,
      orderId: finalOrderId,
      recoveredRevenue: recoveredAmount,
    });
  } catch (error) {
    console.error("convertFollowUpToOrder error:", error);
    return res.status(500).json({ success: false, message: error.message });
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

    const agentName = req.user?.name || req.user?.email || "Sales Agent";
    const agentId = req.user?.id || null;

    if (await isWithCourier(task.orderId)) {
      return res.status(409).json({ success: false, message: "This order is already with the courier — cancel it from Steadfast / Pathao." });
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
        note: note || "Cancelled by agent during follow-up",
      },
    });

    const updated = await prisma.followUpTask.update({
      where: { id },
      data: {
        bucket: "CANCELLED",
        followUpType: "Cancelled Order",
        status: "Not Interested",
        assignedAgentId: task.assignedAgentId || agentId,
        assignedAgentName: task.assignedAgentName || agentName,
        lastContactedAt: new Date(),
        notes: note || task.notes,
      },
      include: { logs: { orderBy: { createdAt: "desc" } } },
    });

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

// PATCH /api/follow-ups/:id/status
exports.updateFollowUpStatus = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;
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
