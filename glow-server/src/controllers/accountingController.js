const prisma = require("../utils/db.js");
const { successResponse, errorResponse } = require("../utils/responseHandler");
const adSync = require("../services/adSpendSync");

// ---- dates: every report counts Bangladesh calendar days (UTC+6), whatever the server's clock zone
const DAY_MS = 86400000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}/;
const bdTodayStr = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const dayPlus = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);
const bdDayStart = (d) => new Date(`${d}T00:00:00.000+06:00`);
const bdDayEnd = (d) => new Date(`${d}T23:59:59.999+06:00`);
const monthEndOf = (y, m) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10); // m: 0-11

/** { start, end } as YYYY-MM-DD (Bangladesh days) for a preset, or nulls for all time */
function presetDays(period) {
  const t = bdTodayStr();
  const [y, m] = t.split("-").map(Number);
  switch (String(period || "").toLowerCase()) {
    case "today": return { start: t, end: t };
    case "yesterday": { const d = dayPlus(t, -1); return { start: d, end: d }; }
    case "this_week": { const dow = new Date(`${t}T00:00:00Z`).getUTCDay(); return { start: dayPlus(t, -dow), end: t }; } // Sunday first
    case "last_7_days":
    case "last_7": return { start: dayPlus(t, -6), end: t };
    case "last_30_days":
    case "last_30": return { start: dayPlus(t, -29), end: t };
    case "this_month": return { start: `${t.slice(0, 7)}-01`, end: monthEndOf(y, m - 1) };
    case "last_month": { const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10); return { start: first, end: monthEndOf(y, m - 2) }; }
    case "this_year": return { start: `${y}-01-01`, end: `${y}-12-31` };
    case "last_year": return { start: `${y - 1}-01-01`, end: `${y - 1}-12-31` };
    default: return { start: null, end: null };
  }
}

/**
 * Helper: Parse date filter parameters (period, startDate, endDate) into a Bangladesh-day range.
 * startDay / endDay are the YYYY-MM-DD days; startDate / endDate the matching instants.
 */
function parseDateFilter(query) {
  const { period, startDate, endDate } = query;
  let { start, end } = presetDays(period);
  if (startDate && DAY_RE.test(String(startDate))) start = String(startDate).slice(0, 10);
  if (endDate && DAY_RE.test(String(endDate))) end = String(endDate).slice(0, 10);

  const filter = {};
  if (start) filter.gte = bdDayStart(start);
  if (end) filter.lte = bdDayEnd(end);

  return {
    dateFilter: Object.keys(filter).length > 0 ? filter : null,
    startDate: start ? bdDayStart(start) : null,
    endDate: end ? bdDayEnd(end) : null,
    startDay: start,
    endDay: end,
  };
}

/**
 * Helper: Generate unique voucher number
 */
function generateVoucherNumber(type = "EXPENSE") {
  const prefix = type === "INCOME" ? "INC" : "EXP";
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randomHex = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${dateStr}-${randomHex}`;
}

// ============================================================================
// 1. ACCOUNT HEADS
// ============================================================================

/**
 * GET /api/accounting/heads
 * List all account heads with optional filters (type, status, search) and aggregate stats
 */
exports.getAccountHeads = async (req, res) => {
  try {
    const { type, status, search } = req.query;

    const where = {};
    if (type && ["INCOME", "EXPENSE"].includes(type.toUpperCase())) {
      where.type = type.toUpperCase();
    }
    if (status !== undefined && status !== "all") {
      where.status = status === "true" || status === true;
    }
    if (search) {
      where.OR = [
        { title: { contains: search } },
        { code: { contains: search } },
        { description: { contains: search } },
      ];
    }

    const heads = await prisma.accountHead.findMany({
      where,
      include: {
        transactions: {
          select: {
            amount: true,
          },
        },
      },
      orderBy: [{ type: "asc" }, { title: "asc" }],
    });

    // Compute total amount and transaction count for each head
    const data = heads.map((head) => {
      const transactionCount = head.transactions.length;
      const totalAmount = head.transactions.reduce(
        (sum, t) => sum + parseFloat(t.amount || 0),
        0,
      );
      const { transactions, ...rest } = head;
      return {
        ...rest,
        transactionCount,
        totalAmount,
      };
    });

    return successResponse(res, "Account heads retrieved successfully", data);
  } catch (error) {
    console.error("getAccountHeads error:", error);
    return errorResponse(
      res,
      "Failed to retrieve account heads",
      500,
      error.message,
    );
  }
};

/**
 * POST /api/accounting/heads
 * Create new account head
 */
exports.createAccountHead = async (req, res) => {
  try {
    const { title, type, description, status = true, code } = req.body;

    if (!title || !type) {
      return errorResponse(
        res,
        "Title and Type (INCOME or EXPENSE) are required",
        400,
      );
    }

    const headType = type.toUpperCase();
    if (!["INCOME", "EXPENSE"].includes(headType)) {
      return errorResponse(res, "Type must be either INCOME or EXPENSE", 400);
    }

    // Check title uniqueness
    const existing = await prisma.accountHead.findFirst({
      where: { title: { equals: title.trim() } },
    });
    if (existing) {
      return errorResponse(res, `Account Head '${title}' already exists`, 409);
    }

    // Auto generate code if not provided
    let headCode = code ? code.trim() : null;
    if (!headCode) {
      const count = await prisma.accountHead.count({
        where: { type: headType },
      });
      const prefix = headType === "INCOME" ? "AH-INC" : "AH-EXP";
      headCode = `${prefix}-${String(count + 1).padStart(3, "0")}`;
    }

    const newHead = await prisma.accountHead.create({
      data: {
        title: title.trim(),
        code: headCode,
        type: headType,
        description: description ? description.trim() : null,
        status: Boolean(status),
      },
    });

    return successResponse(
      res,
      "Account head created successfully",
      newHead,
      201,
    );
  } catch (error) {
    console.error("createAccountHead error:", error);
    return errorResponse(
      res,
      "Failed to create account head",
      500,
      error.message,
    );
  }
};

/**
 * PUT /api/accounting/heads/:id
 * Update account head
 */
exports.updateAccountHead = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { title, type, description, status, code } = req.body;

    const head = await prisma.accountHead.findUnique({ where: { id } });
    if (!head) {
      return errorResponse(res, "Account head not found", 404);
    }

    const updateData = {};
    if (title !== undefined) updateData.title = title.trim();
    if (code !== undefined) updateData.code = code.trim();
    if (
      type !== undefined &&
      ["INCOME", "EXPENSE"].includes(type.toUpperCase())
    ) {
      updateData.type = type.toUpperCase();
    }
    if (description !== undefined)
      updateData.description = description ? description.trim() : null;
    if (status !== undefined) updateData.status = Boolean(status);

    const updated = await prisma.accountHead.update({
      where: { id },
      data: updateData,
    });

    return successResponse(res, "Account head updated successfully", updated);
  } catch (error) {
    console.error("updateAccountHead error:", error);
    return errorResponse(
      res,
      "Failed to update account head",
      500,
      error.message,
    );
  }
};

/**
 * DELETE /api/accounting/heads/:id
 * Delete or deactivate account head
 */
exports.deleteAccountHead = async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const head = await prisma.accountHead.findUnique({
      where: { id },
      include: {
        _count: { select: { transactions: true } },
      },
    });

    if (!head) {
      return errorResponse(res, "Account head not found", 404);
    }

    // Prevent deletion if transactions are linked
    if (head._count.transactions > 0) {
      return errorResponse(
        res,
        `Cannot delete head '${head.title}' because it has ${head._count.transactions} linked transaction(s). You can deactivate it instead.`,
        400,
      );
    }

    await prisma.accountHead.delete({ where: { id } });

    return successResponse(res, "Account head deleted successfully", null);
  } catch (error) {
    console.error("deleteAccountHead error:", error);
    return errorResponse(
      res,
      "Failed to delete account head",
      500,
      error.message,
    );
  }
};

/**
 * POST /api/accounting/heads/seed-defaults
 * Seed standard e-commerce Account Heads
 */
exports.seedDefaultHeads = async (req, res) => {
  try {
    const { ensureAccountHeads } = require("../utils/defaultAccountHeads");
    const createdCount = await ensureAccountHeads(prisma);
    return successResponse(
      res,
      `Default account heads initialized (${createdCount} new heads created)`,
      { createdCount },
    );
  } catch (error) {
    console.error("seedDefaultHeads error:", error);
    return errorResponse(
      res,
      "Failed to seed default account heads",
      500,
      error.message,
    );
  }
};

// ============================================================================
// 2. INCOME & EXPENSE TRANSACTIONS
// ============================================================================

/**
 * GET /api/accounting/transactions
 * List paginated transactions with flexible filtering
 */
exports.getTransactions = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      type,
      accountHeadId,
      paymentMethod,
      search,
      orderId,
      shipmentId,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.max(1, parseInt(limit));
    const skip = (pageNum - 1) * limitNum;

    const { dateFilter } = parseDateFilter(req.query);

    const where = {};
    if (type && ["INCOME", "EXPENSE"].includes(type.toUpperCase())) {
      where.type = type.toUpperCase();
    }
    if (accountHeadId) {
      where.accountHeadId = parseInt(accountHeadId);
    }
    if (paymentMethod && paymentMethod !== "all") {
      where.paymentMethod = { equals: paymentMethod };
    }
    if (dateFilter) {
      where.date = dateFilter;
    }
    if (orderId) {
      where.orderId = parseInt(orderId);
    }
    if (shipmentId) {
      where.shipmentId = parseInt(shipmentId);
    }
    if (search) {
      where.OR = [
        { voucherNo: { contains: search } },
        { reference: { contains: search } },
        { note: { contains: search } },
        { accountHead: { title: { contains: search } } },
      ];
    }

    const [totalItems, transactions, incomeAgg, expenseAgg] = await Promise.all(
      [
        prisma.accountTransaction.count({ where }),
        prisma.accountTransaction.findMany({
          where,
          include: {
            accountHead: true,
            order: {
              select: {
                id: true,
                orderNumber: true,
                grandTotal: true,
                status: true,
              },
            },
            shipment: {
              select: {
                id: true,
                trackingCode: true,
                courier: true,
                status: true,
              },
            },
          },
          orderBy: { date: "desc" },
          skip,
          take: limitNum,
        }),
        prisma.accountTransaction.aggregate({
          where: { ...where, type: "INCOME" },
          _sum: { amount: true },
        }),
        prisma.accountTransaction.aggregate({
          where: { ...where, type: "EXPENSE" },
          _sum: { amount: true },
        }),
      ],
    );

    const totalIncome = parseFloat(incomeAgg._sum.amount || 0);
    const totalExpense = parseFloat(expenseAgg._sum.amount || 0);
    const netBalance = totalIncome - totalExpense;

    return successResponse(res, "Transactions retrieved successfully", {
      transactions,
      summary: {
        totalIncome,
        totalExpense,
        netBalance,
      },
      pagination: {
        totalItems,
        totalPages: Math.ceil(totalItems / limitNum),
        currentPage: pageNum,
        limit: limitNum,
      },
    });
  } catch (error) {
    console.error("getTransactions error:", error);
    return errorResponse(
      res,
      "Failed to retrieve transactions",
      500,
      error.message,
    );
  }
};

/**
 * POST /api/accounting/transactions
 * Record new income or expense voucher entry
 */
exports.createTransaction = async (req, res) => {
  try {
    const {
      type,
      accountHeadId,
      amount,
      date = new Date(),
      paymentMethod = "Cash",
      reference,
      note,
      attachment,
      orderId,
      shipmentId,
    } = req.body;

    if (!type || !accountHeadId || amount === undefined) {
      return errorResponse(
        res,
        "Type, Account Head and Amount are required",
        400,
      );
    }

    const transType = type.toUpperCase();
    if (!["INCOME", "EXPENSE"].includes(transType)) {
      return errorResponse(res, "Type must be INCOME or EXPENSE", 400);
    }

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return errorResponse(res, "Amount must be a positive number", 400);
    }

    const head = await prisma.accountHead.findUnique({
      where: { id: parseInt(accountHeadId) },
    });
    if (!head) {
      return errorResponse(res, "Account Head not found", 404);
    }

    const voucherNo = req.body.voucherNo
      ? req.body.voucherNo.trim()
      : generateVoucherNumber(transType);

    const transaction = await prisma.accountTransaction.create({
      data: {
        voucherNo,
        type: transType,
        accountHeadId: head.id,
        amount: parsedAmount,
        date: new Date(date),
        paymentMethod: paymentMethod || "Cash",
        reference: reference ? reference.trim() : null,
        note: note ? note.trim() : null,
        attachment: attachment || null,
        orderId: orderId ? parseInt(orderId) : null,
        shipmentId: shipmentId ? parseInt(shipmentId) : null,
        createdById: req.user?.id || null,
      },
      include: {
        accountHead: true,
      },
    });

    return successResponse(
      res,
      "Transaction recorded successfully",
      transaction,
      201,
    );
  } catch (error) {
    console.error("createTransaction error:", error);
    return errorResponse(
      res,
      "Failed to record transaction",
      500,
      error.message,
    );
  }
};

/**
 * GET /api/accounting/transactions/:id
 * Get details of a single transaction
 */
exports.getTransactionById = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const transaction = await prisma.accountTransaction.findUnique({
      where: { id },
      include: {
        accountHead: true,
        order: true,
        shipment: true,
      },
    });

    if (!transaction) {
      return errorResponse(res, "Transaction not found", 404);
    }

    return successResponse(res, "Transaction retrieved", transaction);
  } catch (error) {
    console.error("getTransactionById error:", error);
    return errorResponse(
      res,
      "Failed to retrieve transaction",
      500,
      error.message,
    );
  }
};

/**
 * PUT /api/accounting/transactions/:id
 * Update transaction entry
 */
exports.updateTransaction = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const {
      type,
      accountHeadId,
      amount,
      date,
      paymentMethod,
      reference,
      note,
      attachment,
      orderId,
      shipmentId,
    } = req.body;

    const existing = await prisma.accountTransaction.findUnique({
      where: { id },
    });
    if (!existing) {
      return errorResponse(res, "Transaction not found", 404);
    }
    // daily ad spend vouchers follow Meta / Google and the Ad Spend page; change them there
    if (adSync.isAutoVoucher(existing.voucherNo)) {
      return errorResponse(res, "This ad spend voucher is posted automatically from Meta / Google and the Ad Spend page. Change it there.", 400);
    }

    const updateData = {};
    if (type && ["INCOME", "EXPENSE"].includes(type.toUpperCase())) {
      updateData.type = type.toUpperCase();
    }
    if (accountHeadId) {
      updateData.accountHeadId = parseInt(accountHeadId);
    }
    if (amount !== undefined) {
      const parsed = parseFloat(amount);
      if (isNaN(parsed) || parsed <= 0) {
        return errorResponse(res, "Amount must be a positive number", 400);
      }
      updateData.amount = parsed;
    }
    if (date) updateData.date = new Date(date);
    if (paymentMethod !== undefined) updateData.paymentMethod = paymentMethod;
    if (reference !== undefined)
      updateData.reference = reference ? reference.trim() : null;
    if (note !== undefined) updateData.note = note ? note.trim() : null;
    if (attachment !== undefined) updateData.attachment = attachment;
    if (orderId !== undefined)
      updateData.orderId = orderId ? parseInt(orderId) : null;
    if (shipmentId !== undefined)
      updateData.shipmentId = shipmentId ? parseInt(shipmentId) : null;

    const updated = await prisma.accountTransaction.update({
      where: { id },
      data: updateData,
      include: { accountHead: true },
    });

    return successResponse(res, "Transaction updated successfully", updated);
  } catch (error) {
    console.error("updateTransaction error:", error);
    return errorResponse(
      res,
      "Failed to update transaction",
      500,
      error.message,
    );
  }
};

/**
 * DELETE /api/accounting/transactions/:id
 * Delete transaction entry
 */
exports.deleteTransaction = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const existing = await prisma.accountTransaction.findUnique({
      where: { id },
    });
    if (!existing) {
      return errorResponse(res, "Transaction not found", 404);
    }
    // daily ad spend vouchers follow Meta / Google and the Ad Spend page; change them there
    if (adSync.isAutoVoucher(existing.voucherNo)) {
      return errorResponse(res, "This ad spend voucher is posted automatically from Meta / Google and the Ad Spend page. Change it there.", 400);
    }

    await prisma.accountTransaction.delete({ where: { id } });
    return successResponse(res, "Transaction deleted successfully", null);
  } catch (error) {
    console.error("deleteTransaction error:", error);
    return errorResponse(
      res,
      "Failed to delete transaction",
      500,
      error.message,
    );
  }
};

// ============================================================================
// 3. DASHBOARD FINANCIAL KPIS
// ============================================================================

// ============================================================================
// PROFIT & LOSS CORE — one calculation for the P&L statement and the dashboard
// ============================================================================

const n2 = (v) => {
  const x = parseFloat(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (v) => Math.round(n2(v) * 100) / 100;
const pct = (part, whole) => (whole > 0 ? r2((part / whole) * 100) : 0);
const settlementOf = (shipment) =>
  shipment && shipment.metadata && typeof shipment.metadata === "object" ? shipment.metadata.settlement || null : null;
// statuses still on their way to the customer (confirmed, not delivered or returned yet)
const OPEN_STATUSES = ["Confirmed", "Processing", "ReadyToShip", "InCourier", "ShipLater", "Hold", "PreOrder", "Shipped"];

/**
 * Everything the Profit & Loss statement shows for a Bangladesh-day range.
 *  Sales            delivered orders (by order date), cash actually collected for partial deliveries
 *  Cost of sales    product cost of the units kept + courier charges of delivered and returned parcels
 *  Expenses         every expense voucher by head (ad spend is posted daily, automatically)
 *  Net profit       revenue - cost of sales - expenses
 * Plus the order counts, returns and money still with the courier, for the details pages.
 */
async function computeProfitAndLoss({ dateFilter, startDay, endDay }) {
  // ad spend vouchers for these days (Meta / Google), when the period has an end
  if (startDay && endDay) await adSync.ensureSynced(startDay, endDay).catch(() => {});

  const orderDate = dateFilter ? { orderDate: dateFilter } : {};
  const [orders, incomes, expenseTx, returnsAgg, returnedParcels, openOrders, otherOrders, paymentAgg, adDaily] = await Promise.all([
    prisma.onlineOrder.findMany({
      where: { status: "Delivered", ...orderDate },
      select: {
        id: true, grandTotal: true, totalAmount: true, discount: true, voucher_promo: true, shippingCost: true,
        paidAmount: true, dueAmount: true, advanceAmount: true,
        shippingAddress: { select: { district: true, city: true, address: true } },
        shipment: { select: { recipientAddress: true, courierCharge: true, metadata: true, status: true } },
        orderItems: {
          select: {
            quantity: true, returnedQty: true, unitPrice: true,
            product: { select: { costPrice: true, insideDhakaDeliveryCharge: true, outsideDhakaDeliveryCharge: true } },
            productVariant: { select: { costPrice: true } },
          },
        },
      },
    }),
    prisma.accountTransaction.findMany({
      where: { type: "INCOME", ...(dateFilter ? { date: dateFilter } : {}) },
      select: { amount: true, accountHead: { select: { title: true } } },
    }),
    prisma.accountTransaction.findMany({
      where: { type: "EXPENSE", ...(dateFilter ? { date: dateFilter } : {}) },
      select: { amount: true, voucherNo: true, paymentMethod: true, accountHead: { select: { title: true } } },
    }),
    prisma.saleReturn.aggregate({
      where: dateFilter ? { createdAt: dateFilter } : {},
      _sum: { refundAmount: true },
      _count: { id: true },
    }),
    // parcels the courier took out and brought back: the courier bills them, some customers paid the delivery fee
    prisma.shipment.findMany({
      where: { order: { status: { in: ["Returned", "Cancelled"] }, ...orderDate } },
      select: { courierCharge: true, metadata: true, order: { select: { shippingCost: true, status: true } } },
    }),
    prisma.onlineOrder.findMany({
      where: { status: { in: OPEN_STATUSES }, ...orderDate },
      select: { grandTotal: true, dueAmount: true, status: true, shipment: { select: { id: true } } },
    }),
    prisma.onlineOrder.groupBy({ by: ["status"], where: { status: { in: ["Pending", "Cancelled", "Fake", "Missing", "Lost"] }, ...orderDate }, _count: { id: true } }),
    prisma.payment.aggregate({ where: dateFilter ? { paymentDate: dateFilter } : {}, _sum: { paymentAmount: true }, _count: { id: true } }),
    // only what is booked: campaigns linked to products + manual entries (never the whole ad account)
    adSync.productSpend(startDay || "2024-01-01", endDay || bdTodayStr()).then((r) => r.rows),
  ]);

  // ---- returned parcels
  let paidReturnCount = 0;
  let unpaidReturnCount = 0;
  let returnFeeCollected = 0;
  let returnCourierCost = 0;
  let returnChargeEstimated = 0;
  returnedParcels.forEach((sh) => {
    const st = settlementOf(sh);
    const charge = n2(sh.courierCharge);
    if (charge > 0) returnCourierCost += charge;
    else { returnCourierCost += n2(sh.order?.shippingCost); returnChargeEstimated += 1; }
    if (st && st.outcome === "PAID_RETURN") {
      paidReturnCount += 1;
      returnFeeCollected += n2(st.collectedAmount);
    } else unpaidReturnCount += 1;
  });

  // ---- delivered orders
  let totalSales = 0;
  let grossProductSales = 0;
  let totalDiscounts = 0;
  let totalShippingCollected = 0;
  let partialShortfall = 0;
  let partialCount = 0;
  let totalCOGS = 0;
  let cogsEstimatedItems = 0;
  let totalShippingCost = 0;
  let actualCourierChargeCount = 0;
  let unitsSold = 0;
  let deliveredDue = 0;
  let advanceTotal = 0;
  let paidFromOrders = 0;
  orders.forEach((o) => {
    let saleAmt = n2(o.grandTotal || o.totalAmount);
    // the courier collected less than the bill (partial delivery): count the real cash
    const st = settlementOf(o.shipment);
    if (st && ["PARTIAL", "DELIVERED"].includes(st.outcome) && st.collectedAmount !== null && st.collectedAmount !== undefined && n2(st.collectedAmount) < saleAmt) {
      partialShortfall += saleAmt - n2(st.collectedAmount);
      saleAmt = n2(st.collectedAmount);
    }
    if ((st && st.outcome === "PARTIAL") || o.shipment?.status === "PartialDelivered") partialCount += 1;
    totalSales += saleAmt;
    grossProductSales += n2(o.totalAmount);
    totalDiscounts += n2(o.discount) + n2(o.voucher_promo);
    totalShippingCollected += n2(o.shippingCost);
    deliveredDue += n2(o.dueAmount);
    advanceTotal += n2(o.advanceAmount);
    paidFromOrders += n2(o.paidAmount);

    const addrText = [o.shippingAddress?.district, o.shippingAddress?.city, o.shippingAddress?.address, o.shipment?.recipientAddress]
      .filter(Boolean).join(" ").toLowerCase();
    const isDhaka = addrText.includes("dhaka");
    let maxProductShipping = 0;
    (o.orderItems || []).forEach((item) => {
      const unitCharge = isDhaka ? n2(item.product?.insideDhakaDeliveryCharge) : n2(item.product?.outsideDhakaDeliveryCharge);
      if (unitCharge > maxProductShipping) maxProductShipping = unitCharge;
      // units sent back in a partial delivery were not sold
      const qty = Math.max(0, parseInt(item.quantity || 1) - parseInt(item.returnedQty || 0));
      unitsSold += qty;
      const cost = n2(item.productVariant?.costPrice) > 0 ? n2(item.productVariant.costPrice) : n2(item.product?.costPrice);
      if (!(cost > 0)) cogsEstimatedItems += 1;
      const effectiveCost = cost > 0 ? cost : n2(item.unitPrice) * 0.65;
      totalCOGS += effectiveCost * qty;
    });

    // the courier's own bill when reported, otherwise an estimate
    const actualCharge = n2(o.shipment?.courierCharge);
    if (actualCharge > 0) actualCourierChargeCount += 1;
    totalShippingCost += actualCharge > 0 ? actualCharge : n2(o.shippingCost) > 0 ? n2(o.shippingCost) : maxProductShipping;
  });

  // ---- other income and expenses by head
  const incomeByHead = {};
  let otherIncomeTotal = 0;
  incomes.forEach((t) => {
    const head = t.accountHead?.title || "Other Income";
    incomeByHead[head] = (incomeByHead[head] || 0) + n2(t.amount);
    otherIncomeTotal += n2(t.amount);
  });
  const expensesByHead = {};
  const expenseByMethod = {};
  let totalRecordedExpenses = 0;
  let adExpenseBooked = 0;
  expenseTx.forEach((t) => {
    const head = t.accountHead?.title || "General Expenses";
    const amt = n2(t.amount);
    expensesByHead[head] = (expensesByHead[head] || 0) + amt;
    expenseByMethod[t.paymentMethod || "Cash"] = (expenseByMethod[t.paymentMethod || "Cash"] || 0) + amt;
    totalRecordedExpenses += amt;
    if (adSync.isAutoVoucher(t.voucherNo)) adExpenseBooked += amt;
  });

  // ---- ad spend detail (what the daily ad vouchers are made of)
  const adPlatforms = {};
  adDaily.forEach((r) => {
    const manual = r.source === "manual";
    const k = manual ? `${r.platform} (manual)` : r.platform;
    const x = adPlatforms[k] || { platform: k, label: manual ? `${r.platform} · manual entry` : `${r.platform} · linked campaigns`, source: r.source, usd: 0, bdt: 0 };
    x.usd += r.usd; x.bdt += r.bdt;
    adPlatforms[k] = x;
  });

  const netProductSales = grossProductSales - totalDiscounts;
  const totalRevenue = totalSales + returnFeeCollected + otherIncomeTotal;
  const grossProfit = totalSales + returnFeeCollected - totalCOGS - totalShippingCost - returnCourierCost;
  const grossBase = totalSales + returnFeeCollected;
  const totalExpenses = totalRecordedExpenses + totalShippingCost + returnCourierCost;
  const totalRefunds = n2(returnsAgg._sum?.refundAmount);
  const netProfit = grossProfit + otherIncomeTotal - totalRecordedExpenses;

  const returnedCount = returnedParcels.length;
  const counts = Object.fromEntries(otherOrders.map((g) => [g.status, g._count.id]));
  const openCount = openOrders.length;
  const withCourier = openOrders.filter((o) => o.shipment || ["InCourier", "Shipped"].includes(o.status));

  return {
    revenue: {
      totalSales: r2(totalSales),
      grossProductSales: r2(grossProductSales),
      discountsAndPromos: r2(totalDiscounts),
      netProductSales: r2(netProductSales),
      shippingIncome: r2(totalShippingCollected),
      returnDeliveryFees: r2(returnFeeCollected),
      partialDeliveryShortfall: r2(partialShortfall),
      otherIncome: r2(otherIncomeTotal),
      otherIncomeBreakdown: Object.entries(incomeByHead).map(([head, amount]) => ({ head, amount: r2(amount) })).sort((a, b) => b.amount - a.amount),
      totalRevenue: r2(totalRevenue),
    },
    shippingCost: {
      totalShippingCost: r2(totalShippingCost),
      orderCount: orders.length,
      actualChargeCount: actualCourierChargeCount,
      estimatedChargeCount: orders.length - actualCourierChargeCount,
      returnCourierCost: r2(returnCourierCost),
      returnChargeEstimated,
    },
    cogs: {
      costOfGoodsSold: r2(totalCOGS),
      itemsSoldOrderCount: orders.length,
      unitsSold,
      estimatedItems: cogsEstimatedItems,
    },
    grossProfit: { amount: r2(grossProfit), marginPercent: pct(grossProfit, grossBase) },
    operatingExpenses: {
      breakdown: Object.entries(expensesByHead).map(([head, amount]) => ({ head, amount: r2(amount), auto: head === adSync.AD_HEAD })).sort((a, b) => b.amount - a.amount),
      byPaymentMethod: Object.entries(expenseByMethod).map(([method, amount]) => ({ method, amount: r2(amount) })).sort((a, b) => b.amount - a.amount),
      accountHeadExpenses: r2(totalRecordedExpenses),
      shippingCost: r2(totalShippingCost),
      returnCourierCost: r2(returnCourierCost),
      total: r2(totalExpenses),
    },
    adSpend: {
      booked: r2(adExpenseBooked),
      platforms: Object.values(adPlatforms).map((x) => ({ ...x, usd: r2(x.usd), bdt: r2(x.bdt) })).sort((a, b) => b.bdt - a.bdt),
      head: adSync.AD_HEAD,
    },
    returnsAndLosses: {
      directRefunds: r2(totalRefunds),
      returnCount: returnsAgg._count.id || 0,
      returnedParcels: returnedCount,
      paidReturnCount,
      unpaidReturnCount,
      returnDeliveryFees: r2(returnFeeCollected),
      returnCourierCost: r2(returnCourierCost),
      returnRatio: pct(returnedCount, returnedCount + orders.length),
    },
    orders: {
      delivered: orders.length,
      partial: partialCount,
      returned: returnedCount,
      open: openCount,
      openValue: r2(openOrders.reduce((t, o) => t + n2(o.grandTotal), 0)),
      withCourier: withCourier.length,
      withCourierDue: r2(withCourier.reduce((t, o) => t + n2(o.dueAmount), 0)),
      pending: counts.Pending || 0,
      cancelled: counts.Cancelled || 0,
      fake: counts.Fake || 0,
      lost: (counts.Lost || 0) + (counts.Missing || 0),
      averageOrderValue: orders.length ? r2(totalSales / orders.length) : 0,
      deliveredDue: r2(deliveredDue),
      advanceOnDelivered: r2(advanceTotal),
    },
    collections: {
      payments: r2(n2(paymentAgg._sum?.paymentAmount)),
      paidFromDeliveredOrders: r2(paidFromOrders),
    },
    netProfit: { amount: r2(netProfit), marginPercent: pct(netProfit, totalRevenue) },
  };
}

async function companyInfoOf() {
  const [contactRecord, storeRecord] = await Promise.all([
    prisma.contactUs.findFirst({ select: { address: true, phone_number: true, telephone: true, primary_email: true } }).catch(() => null),
    prisma.storeSetting.findFirst({ select: { siteTitle: true } }).catch(() => null),
  ]);
  return {
    name: storeRecord?.siteTitle || "Glow Korean Beauty",
    address: contactRecord?.address || "",
    phone: contactRecord?.phone_number || contactRecord?.telephone || "",
    email: contactRecord?.primary_email || "",
  };
}

/**
 * GET /api/accounting/dashboard-kpis
 * The same numbers as the Profit & Loss statement, plus where the money is right now.
 */
exports.getDashboardKPIs = async (req, res) => {
  try {
    const range = parseDateFilter(req.query);
    const p = await computeProfitAndLoss(range); // posts any missing ad spend vouchers first
    const [recentTransactions, cash] = await Promise.all([
      prisma.accountTransaction.findMany({ include: { accountHead: true }, orderBy: { date: "desc" }, take: 5 }),
      require("./fundController").cashPosition(range.endDate).catch(() => null),
    ]);
    const courierCost = r2(p.shippingCost.totalShippingCost + p.shippingCost.returnCourierCost);
    return successResponse(res, "Dashboard KPIs retrieved successfully", {
      kpis: {
        totalSales: p.revenue.totalSales,
        totalCollection: r2(Math.max(p.collections.payments, p.collections.paidFromDeliveredOrders)),
        otherIncome: p.revenue.otherIncome,
        returnDeliveryFees: p.revenue.returnDeliveryFees,
        totalRevenue: p.revenue.totalRevenue,
        shippingCost: courierCost,
        courierCharges: courierCost,
        deliveredCourierCost: p.shippingCost.totalShippingCost,
        returnCourierCost: p.shippingCost.returnCourierCost,
        totalExpenses: p.operatingExpenses.total,
        totalExpense: p.operatingExpenses.total,
        operatingExpensesOnly: p.operatingExpenses.accountHeadExpenses,
        adSpend: p.adSpend.booked,
        grossProfit: p.grossProfit.amount,
        grossProfitMargin: p.grossProfit.marginPercent,
        netProfit: p.netProfit.amount,
        netProfitMargin: p.netProfit.marginPercent,
        totalDue: p.orders.deliveredDue,
        totalAdvance: p.orders.advanceOnDelivered,
        cogs: p.cogs.costOfGoodsSold,
        returns: {
          count: p.returnsAndLosses.returnedParcels,
          ratio: p.returnsAndLosses.returnRatio,
          courierCost: p.shippingCost.returnCourierCost,
          directRefunds: p.returnsAndLosses.directRefunds,
          totalValue: p.returnsAndLosses.directRefunds,
        },
        orders: p.orders,
        totalOrders: p.orders.delivered,
        cash,
        // numbers that use a stand-in value because the real one is not known yet
        estimates: {
          courierCharges: p.shippingCost.estimatedChargeCount,
          returnCharges: p.shippingCost.returnChargeEstimated,
          cogsItems: p.cogs.estimatedItems,
        },
      },
      recentTransactions,
      filterApplied: { startDate: range.startDate, endDate: range.endDate },
    });
  } catch (error) {
    console.error("getDashboardKPIs error:", error);
    return errorResponse(res, "Failed to retrieve dashboard KPIs", 500, error.message);
  }
};

// ============================================================================
// 4. HEAD-WISE EXPENSES REPORT
// ============================================================================

/**
 * GET /api/accounting/reports/head-wise-expenses
 * Breakdown and distribution of expenses grouped by Account Head
 */
exports.getHeadWiseExpenses = async (req, res) => {
  try {
    const { dateFilter, startDate, endDate } = parseDateFilter(req.query);

    const where = { type: "EXPENSE" };
    if (dateFilter) {
      where.date = dateFilter;
    }

    const transactions = await prisma.accountTransaction.findMany({
      where,
      include: {
        accountHead: true,
      },
    });

    // Also incorporate courier charges as an automatic breakdown head if shipments exist
    const shipmentWhere = {};
    if (dateFilter) shipmentWhere.createdAt = dateFilter;
    const shipments = await prisma.shipment.findMany({
      where: shipmentWhere,
      select: {
        courier: true,
        courierCharge: true,
        codAmount: true,
        order: { select: { shippingCost: true } },
      },
    });

    let automatedCourierExpense = 0;
    shipments.forEach((s) => {
      const charge = parseFloat(s.courierCharge || 0);
      if (charge > 0) {
        automatedCourierExpense += charge;
      } else {
        automatedCourierExpense += parseFloat(s.order?.shippingCost || 0);
      }
    });

    // Group by head
    const headMap = {};
    let grandTotal = 0;

    transactions.forEach((t) => {
      const headId = t.accountHeadId;
      const headTitle = t.accountHead?.title || "Uncategorized";
      const headCode = t.accountHead?.code || "N/A";
      const amt = parseFloat(t.amount || 0);

      if (!headMap[headId]) {
        headMap[headId] = {
          headId,
          title: headTitle,
          code: headCode,
          amount: 0,
          count: 0,
        };
      }
      headMap[headId].amount += amt;
      headMap[headId].count += 1;
      grandTotal += amt;
    });

    // Add auto courier expense if no manual Courier Delivery Charges transaction was recorded
    const hasCourierTrans = Object.values(headMap).some((h) =>
      h.title.toLowerCase().includes("courier"),
    );
    if (!hasCourierTrans && automatedCourierExpense > 0) {
      headMap["courier-auto"] = {
        headId: 0,
        title: "Courier Shipping Fees (Automated)",
        code: "AH-EXP-AUTO",
        amount: automatedCourierExpense,
        count: shipments.length,
      };
      grandTotal += automatedCourierExpense;
    }

    const breakdown = Object.values(headMap)
      .map((item) => ({
        ...item,
        amount: parseFloat(item.amount.toFixed(2)),
        percentage:
          grandTotal > 0
            ? parseFloat(((item.amount / grandTotal) * 100).toFixed(2))
            : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return successResponse(res, "Head-wise expenses retrieved successfully", {
      breakdown,
      totalExpenses: parseFloat(grandTotal.toFixed(2)),
      filterApplied: { startDate, endDate },
    });
  } catch (error) {
    console.error("getHeadWiseExpenses error:", error);
    return errorResponse(
      res,
      "Failed to retrieve head-wise expenses",
      500,
      error.message,
    );
  }
};

// ============================================================================
// 5. SALES & COLLECTION REPORT
// ============================================================================

/**
 * GET /api/accounting/reports/sales-collection
 * Order-by-order sales and collection list with customer, payment, and courier data
 */
exports.getSalesAndCollectionReport = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      search,
      paymentStatus,
      orderStatus,
      courier,
      paymentMethod,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.max(1, parseInt(limit));
    const skip = (pageNum - 1) * limitNum;

    const { dateFilter, startDate, endDate } = parseDateFilter(req.query);

    const where = {};
    if (dateFilter) {
      where.orderDate = dateFilter;
    }
    if (paymentStatus && paymentStatus !== "all") {
      where.paymentStatus = paymentStatus;
    }
    if (orderStatus && orderStatus !== "all") {
      where.status = orderStatus;
    } else {
      // Strictly Delivered orders
      where.status = "Delivered";
    }
    if (paymentMethod && paymentMethod !== "all") {
      where.paymentMethod = paymentMethod;
    }
    if (courier && courier !== "all") {
      where.shipment = { courier: courier.toUpperCase() };
    }
    if (search) {
      where.OR = [
        { orderNumber: { contains: search } },
        { customer: { fullName: { contains: search } } },
        { customer: { phone: { contains: search } } },
        {
          shipment: { trackingCode: { contains: search } },
        },
      ];
    }

    const [totalItems, orders, aggregates] = await Promise.all([
      prisma.onlineOrder.count({ where }),
      prisma.onlineOrder.findMany({
        where,
        include: {
          customer: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              email: true,
            },
          },
          invoices: {
            select: {
              id: true,
              invoiceNumber: true,
            },
            take: 1,
          },
          shipment: {
            select: {
              id: true,
              courier: true,
              trackingCode: true,
              status: true,
              codAmount: true,
              courierCharge: true,
            },
          },
          payments: {
            select: {
              id: true,
              paymentNumber: true,
              paymentAmount: true,
              paymentMethod: true,
              paymentDate: true,
            },
          },
        },
        orderBy: { orderDate: "desc" },
        skip,
        take: limitNum,
      }),
      prisma.onlineOrder.aggregate({
        where,
        _sum: {
          grandTotal: true,
          paidAmount: true,
          dueAmount: true,
          advanceAmount: true,
        },
      }),
    ]);

    const totalSales = parseFloat(aggregates._sum.grandTotal || 0);
    const totalAdvance = parseFloat(aggregates._sum.advanceAmount || 0);
    const totalCollected = parseFloat(aggregates._sum.paidAmount || 0);
    const totalDue = parseFloat(aggregates._sum.dueAmount || 0);

    return successResponse(res, "Sales and collection report retrieved", {
      orders,
      summary: {
        totalSales: parseFloat(totalSales.toFixed(2)),
        totalCollected: parseFloat(totalCollected.toFixed(2)),
        totalDue: parseFloat(totalDue.toFixed(2)),
        totalAdvance: parseFloat(totalAdvance.toFixed(2)),
        // collected by the courier = everything paid minus the advance
        totalCourierCollected: parseFloat(Math.max(0, totalCollected - totalAdvance).toFixed(2)),
      },
      pagination: {
        totalItems,
        totalPages: Math.ceil(totalItems / limitNum),
        currentPage: pageNum,
        limit: limitNum,
      },
    });
  } catch (error) {
    console.error("getSalesAndCollectionReport error:", error);
    return errorResponse(
      res,
      "Failed to retrieve sales and collection report",
      500,
      error.message,
    );
  }
};

// ============================================================================
// 6. PROFIT & LOSS REPORT
// ============================================================================

/**
 * GET /api/accounting/reports/profit-and-loss
 * Formal Profit & Loss Statement (Revenue, COGS, Gross Profit, Operating Expenses, Returns, Net Profit)
 */
exports.getProfitAndLossReport = async (req, res) => {
  try {
    const range = parseDateFilter(req.query);
    const { courierMoney } = require("../services/courier/courierMoney");
    const [p, companyInfo, couriers] = await Promise.all([
      computeProfitAndLoss(range),
      companyInfoOf(),
      courierMoney().catch(() => null), // a courier being down must not break the report
    ]);
    return successResponse(res, "Profit and loss report generated successfully", {
      period: { startDate: range.startDate, endDate: range.endDate, startDay: range.startDay, endDay: range.endDay },
      companyInfo,
      courierMoney: couriers,
      ...p,
    });
  } catch (error) {
    console.error("getProfitAndLossReport error:", error);
    return errorResponse(res, "Failed to generate profit and loss report", 500, error.message);
  }
};

// ============================================================================
// 7. PRODUCT-WISE SALES REPORT
// ============================================================================

/**
 * GET /api/accounting/reports/product-wise-sales
 * Sales, unit cost, revenue, and gross profit by product
 */
exports.getProductWiseSalesReport = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      search,
      categoryId,
      sortBy = "revenue",
      order = "desc",
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.max(1, parseInt(limit));
    const skip = (pageNum - 1) * limitNum;

    const { dateFilter, startDate, endDate } = parseDateFilter(req.query);

    // Fetch OrderItems within date filter (excluding cancelled orders)
    const itemWhere = {
      onlineOrder: {
        status: { notIn: ["Cancelled", "Returned"] },
        ...(dateFilter ? { orderDate: dateFilter } : {}),
      },
    };

    if (categoryId) {
      itemWhere.product = {
        subCategory: {
          categoryId: parseInt(categoryId),
        },
      };
    }

    if (search) {
      itemWhere.product = {
        ...(itemWhere.product || {}),
        OR: [
          { productName: { contains: search } },
          { sku: { contains: search } },
        ],
      };
    }

    const orderItems = await prisma.orderItem.findMany({
      where: itemWhere,
      select: {
        productId: true,
        productVariantId: true,
        quantity: true,
        returnedQty: true,
        unitPrice: true,
        lineTotal: true,
        productVariant: {
          select: {
            id: true,
            sku: true,
            price: true,
            costPrice: true,
          },
        },
        product: {
          select: {
            id: true,
            productName: true,
            sku: true,
            price: true,
            costPrice: true,
            subCategory: {
              select: {
                name: true,
                category: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    // Group by product
    const productMap = {};
    orderItems.forEach((item) => {
      const pId = item.productId;
      if (!productMap[pId]) {
        productMap[pId] = {
          productId: pId,
          productName: item.product?.productName || "Unknown Product",
          sku: item.product?.sku || "N/A",
          category: item.product?.subCategory?.category?.name || "General",
          sellingPrice: parseFloat(item.product?.price || item.unitPrice || 0),
          costPrice: 0,
          unitsSold: 0,
          totalRevenue: 0,
          totalCost: 0,
          grossProfit: 0,
          _hasRealCost: false,
        };
      }

      // units sent back in a partial delivery were not sold
      const orderedQty = parseInt(item.quantity || 1);
      const qty = Math.max(0, orderedQty - parseInt(item.returnedQty || 0));
      const lineRev =
        orderedQty > 0
          ? (parseFloat(item.lineTotal || parseFloat(item.unitPrice || 0) * orderedQty) * qty) / orderedQty
          : 0;

      // Priority: Variant costPrice -> Base product costPrice
      const variantCost = parseFloat(item.productVariant?.costPrice || 0);
      const prodCost = parseFloat(item.product?.costPrice || 0);
      const realCost = variantCost > 0 ? variantCost : prodCost;

      const costPerUnit =
        realCost > 0 ? realCost : parseFloat(item.unitPrice || 0) * 0.65;
      const lineCost = costPerUnit * qty;

      if (realCost > 0) {
        productMap[pId]._hasRealCost = true;
      }

      productMap[pId].unitsSold += qty;
      productMap[pId].totalRevenue += lineRev;
      productMap[pId].totalCost += lineCost;
      productMap[pId].grossProfit += lineRev - lineCost;
    });

    let list = Object.values(productMap).map((p) => {
      const avgCostPerUnit = p.unitsSold > 0 ? p.totalCost / p.unitsSold : 0;
      const avgSellingPrice =
        p.unitsSold > 0 ? p.totalRevenue / p.unitsSold : p.sellingPrice;
      return {
        ...p,
        sellingPrice: parseFloat(avgSellingPrice.toFixed(2)),
        costPrice: p._hasRealCost ? parseFloat(avgCostPerUnit.toFixed(2)) : 0,
        totalRevenue: parseFloat(p.totalRevenue.toFixed(2)),
        totalCost: parseFloat(p.totalCost.toFixed(2)),
        grossProfit: parseFloat(p.grossProfit.toFixed(2)),
        profitMargin:
          p.totalRevenue > 0
            ? parseFloat(((p.grossProfit / p.totalRevenue) * 100).toFixed(2))
            : 0,
      };
    });

    // Sorting
    if (sortBy === "quantity") {
      list.sort((a, b) =>
        order === "asc" ? a.unitsSold - b.unitsSold : b.unitsSold - a.unitsSold,
      );
    } else if (sortBy === "profit") {
      list.sort((a, b) =>
        order === "asc"
          ? a.grossProfit - b.grossProfit
          : b.grossProfit - a.grossProfit,
      );
    } else {
      list.sort((a, b) =>
        order === "asc"
          ? a.totalRevenue - b.totalRevenue
          : b.totalRevenue - a.totalRevenue,
      );
    }

    const totalItems = list.length;
    const paginatedList = list.slice(skip, skip + limitNum);

    const grandRevenue = list.reduce((acc, p) => acc + p.totalRevenue, 0);
    const grandProfit = list.reduce((acc, p) => acc + p.grossProfit, 0);
    const grandUnits = list.reduce((acc, p) => acc + p.unitsSold, 0);

    return successResponse(res, "Product-wise sales report retrieved", {
      products: paginatedList,
      summary: {
        totalRevenue: parseFloat(grandRevenue.toFixed(2)),
        totalGrossProfit: parseFloat(grandProfit.toFixed(2)),
        totalUnitsSold: grandUnits,
        totalProducts: totalItems,
      },
      pagination: {
        totalItems,
        totalPages: Math.ceil(totalItems / limitNum),
        currentPage: pageNum,
        limit: limitNum,
      },
    });
  } catch (error) {
    console.error("getProductWiseSalesReport error:", error);
    return errorResponse(
      res,
      "Failed to retrieve product-wise sales report",
      500,
      error.message,
    );
  }
};

// ============================================================================
// 8. DATE-WISE FINANCIAL REPORT
// ============================================================================

/**
 * GET /api/accounting/reports/date-wise
 * Daily aggregation of Sales, Collections, Expenses, Courier Charges, Returns and Net
 */
exports.getDateWiseReport = async (req, res) => {
  try {
    const { dateFilter, startDate, endDate } = parseDateFilter(req.query);

    // Fetch Orders
    const orderWhere = { status: { notIn: ["Cancelled", "Returned"] } };
    if (dateFilter) orderWhere.orderDate = dateFilter;
    const orders = await prisma.onlineOrder.findMany({
      where: orderWhere,
      select: {
        id: true,
        orderDate: true,
        grandTotal: true,
        paidAmount: true,
      },
    });

    // Fetch Payments
    const paymentWhere = {};
    if (dateFilter) paymentWhere.paymentDate = dateFilter;
    const payments = await prisma.payment.findMany({
      where: paymentWhere,
      select: {
        paymentAmount: true,
        paymentDate: true,
      },
    });

    // Fetch Expenses
    const expWhere = { type: "EXPENSE" };
    if (dateFilter) expWhere.date = dateFilter;
    const expenses = await prisma.accountTransaction.findMany({
      where: expWhere,
      select: {
        amount: true,
        date: true,
      },
    });

    // Group by Date string YYYY-MM-DD
    const dateMap = {};

    const getDateKey = (d) => new Date(d).toISOString().slice(0, 10);

    orders.forEach((o) => {
      const k = getDateKey(o.orderDate);
      if (!dateMap[k]) {
        dateMap[k] = {
          date: k,
          orderCount: 0,
          sales: 0,
          collections: 0,
          expenses: 0,
          netFlow: 0,
        };
      }
      dateMap[k].orderCount += 1;
      dateMap[k].sales += parseFloat(o.grandTotal || 0);
      dateMap[k].collections += parseFloat(o.paidAmount || 0);
    });

    payments.forEach((p) => {
      const k = getDateKey(p.paymentDate);
      if (!dateMap[k]) {
        dateMap[k] = {
          date: k,
          orderCount: 0,
          sales: 0,
          collections: 0,
          expenses: 0,
          netFlow: 0,
        };
      }
      // Use maximum of payment record or order paid to avoid double counting
      const amt = parseFloat(p.paymentAmount || 0);
      if (amt > dateMap[k].collections) {
        dateMap[k].collections = amt;
      }
    });

    expenses.forEach((e) => {
      const k = getDateKey(e.date);
      if (!dateMap[k]) {
        dateMap[k] = {
          date: k,
          orderCount: 0,
          sales: 0,
          collections: 0,
          expenses: 0,
          netFlow: 0,
        };
      }
      dateMap[k].expenses += parseFloat(e.amount || 0);
    });

    const dailyList = Object.values(dateMap)
      .map((d) => {
        const netFlow = d.collections - d.expenses;
        return {
          date: d.date,
          orderCount: d.orderCount,
          sales: parseFloat(d.sales.toFixed(2)),
          collections: parseFloat(d.collections.toFixed(2)),
          expenses: parseFloat(d.expenses.toFixed(2)),
          netFlow: parseFloat(netFlow.toFixed(2)),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const grandSales = dailyList.reduce((acc, d) => acc + d.sales, 0);
    const grandCollections = dailyList.reduce(
      (acc, d) => acc + d.collections,
      0,
    );
    const grandExpenses = dailyList.reduce((acc, d) => acc + d.expenses, 0);
    const grandNet = grandCollections - grandExpenses;

    return successResponse(res, "Date-wise report retrieved successfully", {
      records: dailyList,
      summary: {
        totalSales: parseFloat(grandSales.toFixed(2)),
        totalCollections: parseFloat(grandCollections.toFixed(2)),
        totalExpenses: parseFloat(grandExpenses.toFixed(2)),
        netCashFlow: parseFloat(grandNet.toFixed(2)),
      },
      filterApplied: { startDate, endDate },
    });
  } catch (error) {
    console.error("getDateWiseReport error:", error);
    return errorResponse(
      res,
      "Failed to retrieve date-wise report",
      500,
      error.message,
    );
  }
};

// ============================================================================
// 9. COURIER-WISE SALES REPORT (STEADFAST & PATHAO)
// ============================================================================

/**
 * GET /api/accounting/reports/courier-wise
 * Comparative courier financial report for Steadfast and Pathao
 */
exports.getCourierWiseSalesReport = async (req, res) => {
  try {
    const { dateFilter, startDate, endDate } = parseDateFilter(req.query);
    const { courier } = req.query;

    const where = {};
    if (dateFilter) where.createdAt = dateFilter;
    if (courier && courier !== "all") {
      where.courier = courier.toUpperCase();
    }

    const shipments = await prisma.shipment.findMany({
      where,
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            orderDate: true,
            grandTotal: true,
            shippingCost: true,
            customer: {
              select: {
                fullName: true,
                phone: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Aggregation per courier
    const courierStats = {
      STEADFAST: {
        name: "Steadfast Courier",
        totalParcels: 0,
        delivered: 0,
        inTransit: 0,
        returned: 0,
        totalCodSent: 0,
        deliveredCodCollected: 0,
        pendingCod: 0,
        courierCharges: 0,
        netRealized: 0,
        successRate: 0,
        returnRate: 0,
      },
      PATHAO: {
        name: "Pathao Courier",
        totalParcels: 0,
        delivered: 0,
        inTransit: 0,
        returned: 0,
        totalCodSent: 0,
        deliveredCodCollected: 0,
        pendingCod: 0,
        courierCharges: 0,
        netRealized: 0,
        successRate: 0,
        returnRate: 0,
      },
    };

    const parcelList = [];

    shipments.forEach((s) => {
      const cKey = (s.courier || "STEADFAST").toUpperCase();
      if (!courierStats[cKey]) {
        courierStats[cKey] = {
          name: s.courier,
          totalParcels: 0,
          delivered: 0,
          inTransit: 0,
          returned: 0,
          totalCodSent: 0,
          deliveredCodCollected: 0,
          pendingCod: 0,
          courierCharges: 0,
          netRealized: 0,
          successRate: 0,
          returnRate: 0,
        };
      }

      const target = courierStats[cKey];
      target.totalParcels += 1;

      const codAmt = parseFloat(s.codAmount || s.order?.grandTotal || 0);
      target.totalCodSent += codAmt;

      // Compute shipment courier charges using own order shippingCost (no COD commission)
      let sCharge = parseFloat(s.courierCharge || 0);
      if (sCharge <= 0) {
        sCharge = parseFloat(s.order?.shippingCost || 0);
      }
      target.courierCharges += sCharge;

      const status = s.status;
      if (status === "Delivered") {
        target.delivered += 1;
        target.deliveredCodCollected += codAmt;
      } else if (status === "Returned") {
        target.returned += 1;
      } else {
        target.inTransit += 1;
        target.pendingCod += codAmt;
      }

      parcelList.push({
        id: s.id,
        trackingCode: s.trackingCode,
        orderNumber: s.order?.orderNumber,
        orderDate: s.order?.orderDate,
        recipientName: s.recipientName || s.order?.customer?.fullName,
        recipientPhone: s.recipientPhone || s.order?.customer?.phone,
        courier: cKey,
        codAmount: codAmt,
        courierCharge: sCharge,
        status: s.status,
        createdAt: s.createdAt,
      });
    });

    // Compute rates and net realization
    Object.keys(courierStats).forEach((k) => {
      const c = courierStats[k];
      c.netRealized = c.deliveredCodCollected - c.courierCharges;
      c.successRate =
        c.totalParcels > 0
          ? parseFloat(((c.delivered / c.totalParcels) * 100).toFixed(2))
          : 0;
      c.returnRate =
        c.totalParcels > 0
          ? parseFloat(((c.returned / c.totalParcels) * 100).toFixed(2))
          : 0;

      c.totalCodSent = parseFloat(c.totalCodSent.toFixed(2));
      c.deliveredCodCollected = parseFloat(c.deliveredCodCollected.toFixed(2));
      c.pendingCod = parseFloat(c.pendingCod.toFixed(2));
      c.courierCharges = parseFloat(c.courierCharges.toFixed(2));
      c.netRealized = parseFloat(c.netRealized.toFixed(2));
    });

    return successResponse(res, "Courier-wise sales report retrieved", {
      couriers: courierStats,
      shipments: parcelList.slice(0, 100), // First 100 parcels
      filterApplied: { startDate, endDate, courier: courier || "all" },
    });
  } catch (error) {
    console.error("getCourierWiseSalesReport error:", error);
    return errorResponse(
      res,
      "Failed to retrieve courier-wise sales report",
      500,
      error.message,
    );
  }
};
