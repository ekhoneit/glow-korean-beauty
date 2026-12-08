const crypto = require('crypto');
const prisma = require('../utils/db.js');
const { getCourierService } = require('../services/courier');
const fraudCheck = require('../services/courier/fraudCheckService');
const courierConfig = require('../services/courier/courierConfig');
const { zoneOf, chargeAtBooking } = require('../services/courier/courierCharge');
const { successResponse, errorResponse } = require('../utils/responseHandler');
const { setStockContext } = require('../utils/stockContext');

/**
 * Helper: Atomically restore stock for an order's items
 * Ensures products and product variants have their quantities restored
 */
async function restoreOrderStockInTransaction(tx, orderId) {
    const ord = await tx.onlineOrder.findUnique({ where: { id: Number(orderId) }, select: { orderNumber: true } });
    await setStockContext(tx, { type: 'RETURN', refType: 'order', refId: Number(orderId), refLabel: `Order #${ord?.orderNumber || orderId} returned (courier)`, by: 'Courier' });
    const orderItems = await tx.orderItem.findMany({
        where: { onlineOrderId: Number(orderId) },
        include: {
            product: { include: { comboItems: true } },
            productVariant: true
        }
    });

    const restoredItems = [];

    for (const item of orderItems) {
        const qty = parseInt(item.quantity || 1);

        // Combo: checkout deducted each component product, so restore those
        if (!item.productVariantId && item.product?.productType === 'combo' && item.product?.comboItems?.length > 0) {
            for (const cItem of item.product.comboItems) {
                const cQty = parseInt(cItem.quantity || 1) * qty;
                await tx.product.update({
                    where: { id: cItem.productId },
                    data: { quantity: { increment: cQty } }
                });
            }
            restoredItems.push({
                productId: item.productId,
                productVariantId: null,
                productName: item.product?.productName,
                quantity: qty,
                type: 'combo'
            });
            continue;
        }

        if (item.productVariantId) {
            await tx.productVariant.update({
                where: { id: item.productVariantId },
                data: { quantity: { increment: qty } }
            });
            restoredItems.push({
                productId: item.productId,
                productVariantId: item.productVariantId,
                productName: item.product?.productName,
                quantity: qty,
                type: 'variant'
            });
        } else if (item.productId) {
            await tx.product.update({
                where: { id: item.productId },
                data: { quantity: { increment: qty } }
            });
            restoredItems.push({
                productId: item.productId,
                productVariantId: null,
                productName: item.product?.productName,
                quantity: qty,
                type: 'product'
            });
        }
    }

    return restoredItems;
}

/**
 * Create a new courier shipment for an existing order
 * POST /api/shipments/create
 */
/**
 * ORDER PIPELINE ← COURIER
 * Pending → Confirmed → Processing (packaging) → ReadyToShip → InCourier
 *   → Shipped (in transit) ⇄ Hold → Delivered | Returned | Cancelled
 *
 * Maps the normalized courier shipment status onto the order pipeline so
 * orders move between Online-Order tabs automatically. Never moves an order
 * backwards and never reopens a finished order.
 */
const ORDER_STATUS_FROM_SHIPMENT = {
    Pending: 'InCourier',
    InReview: 'InCourier',
    Dispatched: 'InCourier',
    InTransit: 'Shipped',
    Hold: 'Hold',
    Delivered: 'Delivered',
    PartialDelivered: 'Delivered',
    Returned: 'Returned',
    Cancelled: 'Cancelled',
};
const PIPELINE_RANK = {
    Pending: 0, Confirmed: 0, Processing: 0, ReadyToShip: 0, ShipLater: 0, PreOrder: 0,
    InCourier: 1, Shipped: 2, Hold: 2, Delivered: 3, Returned: 4, Cancelled: 4,
};

/**
 * Courier updates can arrive out of order (webhook retries, delayed polls).
 * A shipment never moves backwards: an older status must not overwrite a newer
 * one (e.g. "in_transit" arriving after "delivered").
 */
const SHIPMENT_RANK = {
    Pending: 1, InReview: 1, Dispatched: 1,
    InTransit: 2, Hold: 2,
    Delivered: 3, PartialDelivered: 3,
    Returned: 4, Cancelled: 4,
};
const isStaleShipmentUpdate = (currentStatus, nextStatus) => {
    const cur = SHIPMENT_RANK[currentStatus];
    const next = SHIPMENT_RANK[nextStatus];
    if (cur === undefined || next === undefined) return false;
    return next < cur;
};

/**
 * Read a courier status against where the shipment already is.
 *  - "unknown" / "unknown_approval_pending": the courier itself doesn't know
 *    yet. Record it, but don't move the order or touch money → returns null.
 *  - Steadfast sends "pending" again when a parcel on hold is released. That is
 *    the parcel moving again, not going back to the start → InTransit.
 */
const resolveCourierStatus = (currentStatus, normalizedStatus, rawStatus) => {
    const key = String(rawStatus || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (key.startsWith('unknown')) return null;
    if (currentStatus === 'Hold' && ['Pending', 'InReview', 'Dispatched'].includes(normalizedStatus)) return 'InTransit';
    return normalizedStatus;
};

/** Keep the follow-up queue in step with courier-driven order changes. */
const syncFollowUpForOrderStatus = async (tx, orderId, status) => {
    if (['Returned', 'Cancelled'].includes(status)) {
        await tx.followUpTask.updateMany({
            where: { orderId, bucket: { not: 'CANCELLED' } },
            // courier-driven: the customer refused / couldn't be reached at delivery
            data: { bucket: 'CANCELLED', followUpType: 'Courier Return', status: 'Pending' },
        });
    }
};

const applyCourierStatusToOrder = async (tx, orderId, normalizedShipmentStatus) => {
    if (!orderId) return null;
    const target = ORDER_STATUS_FROM_SHIPMENT[normalizedShipmentStatus];
    if (!target) return null;
    const order = await tx.onlineOrder.findUnique({ where: { id: orderId } });
    if (!order) return null;

    const currentRank = PIPELINE_RANK[order.status];
    // Finished orders (Returned / Cancelled) stay as they are — but make sure the
    // follow-up queue reflects it (the return branch may have just set it).
    if (currentRank >= 4) {
        await syncFollowUpForOrderStatus(tx, orderId, order.status);
        return null;
    }
    if (order.status === target) return null;
    // Manual states we don't model (Missing, Lost, Fake, Trash) stay untouched
    if (currentRank === undefined) return null;
    // Delivered can only turn into Returned/Cancelled (e.g. a later return), nothing else
    if (order.status === 'Delivered' && PIPELINE_RANK[target] < 4) return null;
    // Never move backwards (Hold ⇄ Shipped share a rank and may swap)
    if (PIPELINE_RANK[target] < currentRank) return null;

    const data = { status: target };
    if (target === 'Delivered' && order.paymentMethod === 'COD') {
        // Same settlement as the manual "Mark Delivered" action
        data.paymentStatus = 'Paid';
        data.paidAmount = order.grandTotal;
        data.dueAmount = 0;
    }
    await tx.onlineOrder.update({ where: { id: orderId }, data });
    await syncFollowUpForOrderStatus(tx, orderId, target);
    return target;
};

/**
 * ---------------------------------------------------------------------------
 * Courier settlement — what money actually came back for a parcel
 * ---------------------------------------------------------------------------
 * Bangladesh couriers report these outcomes:
 *   DELIVERED      customer paid in full
 *   PAID_RETURN    customer refused the product but paid the delivery fee.
 *                  Steadfast: rider marks it "partial_delivered" with cod_amount
 *                  equal to the delivery fee. Pathao: "Paid Return".
 *   UNPAID_RETURN  customer refused and paid nothing (Steadfast "cancelled",
 *                  Pathao "Return"). The merchant still pays the courier.
 *   PARTIAL        customer kept some items and paid part of the COD.
 * The result is stored on shipment.metadata.settlement and shipment.courierCharge
 * so the accounting reports count real money instead of the order total.
 */
const SETTLEMENT_OUTCOMES = ['DELIVERED', 'PAID_RETURN', 'UNPAID_RETURN', 'PARTIAL'];
const toAmount = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
};
const readCourierAmounts = (raw) => {
    const r = raw && typeof raw === 'object' ? raw : {};
    const d = r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? { ...r, ...r.data } : r;
    return {
        collected: toAmount(d.cod_amount ?? d.collected_amount ?? d.amount_collected ?? d.cash_collected),
        charge: toAmount(d.delivery_charge ?? d.delivery_fee ?? d.total_fee),
    };
};
const classifyCourierOutcome = ({ rawStatus, normalizedStatus, raw, order }) => {
    const key = String(rawStatus || '').toLowerCase().replace(/[\s-]+/g, '_');
    const { collected, charge } = readCourierAmounts(raw);
    const shipFee = toAmount(order?.shippingCost) || 0;
    // the courier only collects what the advance did not cover
    const grand = Math.max(0, (toAmount(order?.grandTotal) || 0) - (toAmount(order?.advanceAmount) || 0));

    if (key.includes('paid_return') || key.includes('paidreturn')) {
        return { outcome: 'PAID_RETURN', collectedAmount: collected ?? shipFee, courierCharge: charge, needsReview: collected === null };
    }
    if (normalizedStatus === 'Delivered') {
        return { outcome: 'DELIVERED', collectedAmount: collected ?? grand, courierCharge: charge, needsReview: false };
    }
    if (normalizedStatus === 'PartialDelivered') {
        if (collected === null) return { outcome: 'PARTIAL', collectedAmount: null, courierCharge: charge, needsReview: true };
        // Only the delivery fee was collected => the product came back
        const feeCap = Math.max(shipFee, charge || 0) + 1;
        if (collected > 0 && collected <= feeCap && collected < grand) {
            return { outcome: 'PAID_RETURN', collectedAmount: collected, courierCharge: charge, needsReview: false };
        }
        return { outcome: 'PARTIAL', collectedAmount: collected, courierCharge: charge, needsReview: false };
    }
    if (normalizedStatus === 'Returned' || normalizedStatus === 'Cancelled') {
        return { outcome: 'UNPAID_RETURN', collectedAmount: 0, courierCharge: charge, needsReview: false };
    }
    return null;
};

/**
 * Apply a settlement to the order (payment figures, return + stock for returns)
 * and return the fields to write on the shipment.
 * A settlement an admin entered by hand is never overwritten by the courier.
 */
const applyCourierSettlement = async (tx, shipment, { rawStatus, normalizedStatus, raw, manual = null }) => {
    const prevMeta = shipment.metadata && typeof shipment.metadata === 'object' ? shipment.metadata : {};
    const prevSettlement = prevMeta.settlement || null;
    const metadataBase = raw && typeof raw === 'object' ? { ...raw } : { ...prevMeta };
    delete metadataBase.settlement;
    // how the courier charge was found (booking / courier / manual) survives every update
    if (prevMeta.chargeInfo) metadataBase.chargeInfo = prevMeta.chargeInfo;

    // The courier's own figure (Steadfast webhook delivery_charge) is the truth for what it bills.
    // It replaces anything else, an admin's entry included, whatever the parcel's status.
    const reported = manual ? null : readCourierAmounts(raw).charge;
    const courierCharge = reported !== null && reported >= 0 ? reported : null;
    const chargeFields = (out) => {
        if (courierCharge === null) return out;
        const prev = metadataBase.chargeInfo;
        metadataBase.chargeInfo = {
            source: 'courier',
            amount: courierCharge,
            ...(prev && prev.source !== 'courier' && prev.amount !== undefined && prev.amount !== null
                ? { previous: { source: prev.source, amount: prev.amount } }
                : prev?.previous ? { previous: prev.previous } : {}),
            ...(prev?.zone ? { zone: prev.zone } : {}),
            at: new Date().toISOString(),
        };
        out.courierCharge = courierCharge;
        out.metadata = { ...(out.metadata || {}), chargeInfo: metadataBase.chargeInfo };
        return out;
    };
    const keepPrev = () => chargeFields({ metadata: { ...metadataBase, ...(prevSettlement ? { settlement: prevSettlement } : {}) } });

    if (!manual && prevSettlement?.source === 'manual') return keepPrev();

    const order = await tx.onlineOrder.findUnique({
        where: { id: shipment.orderId },
        select: { id: true, status: true, grandTotal: true, shippingCost: true, advanceAmount: true },
    });
    if (!order) return keepPrev();

    const result = manual || classifyCourierOutcome({ rawStatus, normalizedStatus, raw, order });
    // not settled yet: only the courier's charge (if it sent one) is recorded
    if (!result) return keepPrev();

    const grand = toAmount(order.grandTotal) || 0;
    // money paid before delivery stays paid whatever the courier reports
    const advance = toAmount(order.advanceAmount) || 0;
    const codDue = Math.max(0, grand - advance);
    const collected = result.collectedAmount;
    const out = {};

    if (result.outcome === 'PAID_RETURN' || result.outcome === 'UNPAID_RETURN') {
        if (!shipment.isStockRestored) {
            await restoreOrderStockInTransaction(tx, shipment.orderId);
            out.isStockRestored = true;
            out.stockRestoredAt = new Date();
        }
        const paid = advance + Math.max(0, collected || 0);
        await tx.onlineOrder.update({
            where: { id: order.id },
            data: {
                // a courier "cancelled" parcel stays Cancelled; everything else is Returned
                ...(order.status === 'Cancelled' && result.outcome === 'UNPAID_RETURN' ? {} : { status: 'Returned' }),
                paidAmount: paid,
                dueAmount: 0,
                paymentStatus: paid > 0 ? 'Partial' : 'Unpaid',
            },
        });
        await syncFollowUpForOrderStatus(tx, order.id, 'Returned');
    } else if (result.outcome === 'PARTIAL' && collected !== null) {
        const rank = PIPELINE_RANK[order.status];
        await tx.onlineOrder.update({
            where: { id: order.id },
            data: {
                ...(rank !== undefined && rank < 4 ? { status: 'Delivered' } : {}),
                paidAmount: advance + collected,
                // the customer kept part and sent the rest back: nothing more is owed
                dueAmount: 0,
                paymentStatus: advance + collected >= grand ? 'Paid' : 'Partial',
            },
        });
    } else if (result.outcome === 'DELIVERED' && collected !== null && collected > 0 && collected < codDue) {
        // Rider collected less than the bill — keep the real figure
        await tx.onlineOrder.update({
            where: { id: order.id },
            data: { paidAmount: advance + collected, dueAmount: Math.max(0, codDue - collected), paymentStatus: 'Partial' },
        });
    }

    let charge = courierCharge;
    if (manual) {
        // an admin may fill the charge only while the courier has not reported one
        const typed = toAmount(manual.courierCharge);
        if (metadataBase.chargeInfo?.source === 'courier') {
            charge = toAmount(shipment.courierCharge);
        } else if (typed !== null && typed >= 0) {
            charge = typed;
            out.courierCharge = typed;
            metadataBase.chargeInfo = { ...(metadataBase.chargeInfo || {}), source: 'manual', amount: typed, at: new Date().toISOString() };
        }
    }
    chargeFields(out);

    out.metadata = {
        ...metadataBase,
        settlement: {
            outcome: result.outcome,
            collectedAmount: collected,
            courierCharge: charge ?? (toAmount(shipment.courierCharge) || null),
            needsReview: Boolean(result.needsReview),
            courierStatus: rawStatus || null,
            source: manual ? 'manual' : 'courier',
            updatedAt: new Date().toISOString(),
        },
    };
    return out;
};

/**
 * Partial deliveries whose returned items nobody has entered yet, so none is forgotten.
 * GET /api/shipments/partial-pending
 */
const getPartialPending = async (req, res) => {
    try {
        const rows = await prisma.shipment.findMany({
            where: { OR: [{ status: 'PartialDelivered' }, { metadata: { path: ['settlement', 'outcome'], equals: 'PARTIAL' } }] },
            select: {
                id: true, courier: true, consignmentId: true, status: true, updatedAt: true, codAmount: true, metadata: true,
                order: { select: { id: true, orderNumber: true, grandTotal: true, paidAmount: true, customer: { select: { fullName: true, phone: true } } } },
            },
            orderBy: { updatedAt: 'desc' },
            take: 500,
        });
        const pending = rows
            .filter((s) => !s.metadata?.returnedItems)
            .map((s) => ({
                shipmentId: s.id,
                courier: s.courier,
                consignmentId: s.consignmentId,
                orderId: s.order?.id,
                orderNumber: s.order?.orderNumber,
                customerName: s.order?.customer?.fullName || '',
                customerPhone: s.order?.customer?.phone || '',
                grandTotal: toAmount(s.order?.grandTotal) || 0,
                collected: toAmount(s.metadata?.settlement?.collectedAmount),
                since: s.updatedAt,
            }));
        return successResponse(res, 'Partial deliveries waiting for returned items', { count: pending.length, items: pending });
    } catch (error) {
        console.error('getPartialPending error:', error);
        return errorResponse(res, error.message || 'Failed to load partial deliveries', 500);
    }
};

/**
 * Partial delivery: which units the customer sent back, entered by hand.
 * POST /api/shipments/settlement/:id/returned-items  { items: [{ orderItemId, returnedQty }] }
 * They stop counting as sold (cost of goods, product sales). Stock is NOT changed here;
 * the team adjusts it in Inventory when the parcel is back on the shelf.
 */
const saveReturnedItems = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const items = Array.isArray(req.body?.items) ? req.body.items : null;
        if (!items) return errorResponse(res, 'items is required', 400);

        const shipment = await prisma.shipment.findUnique({
            where: { id },
            select: { id: true, orderId: true, status: true, metadata: true, order: { select: { orderItems: { select: { id: true, quantity: true } } } } },
        });
        if (!shipment) return errorResponse(res, 'Shipment not found', 404);
        const outcome = shipment.metadata?.settlement?.outcome;
        if (!(outcome === 'PARTIAL' || shipment.status === 'PartialDelivered')) {
            return errorResponse(res, 'Returned items are entered only for a partially delivered parcel', 409);
        }

        const lines = new Map(shipment.order.orderItems.map((i) => [i.id, i]));
        const updates = [];
        for (const it of items) {
            const line = lines.get(parseInt(it.orderItemId, 10));
            if (!line) return errorResponse(res, 'An item does not belong to this order', 400);
            const qty = parseInt(it.returnedQty, 10);
            if (!Number.isFinite(qty) || qty < 0) return errorResponse(res, 'Returned quantity must be 0 or more', 400);
            if (qty > line.quantity) return errorResponse(res, `Returned quantity can not be more than ordered (${line.quantity})`, 400);
            updates.push({ id: line.id, qty });
        }

        const by = req.user?.name || req.user?.email || 'Admin';
        const prevMeta = shipment.metadata && typeof shipment.metadata === 'object' ? shipment.metadata : {};
        await prisma.$transaction([
            ...updates.map((u) => prisma.orderItem.update({ where: { id: u.id }, data: { returnedQty: u.qty } })),
            prisma.shipment.update({
                where: { id },
                data: {
                    metadata: {
                        ...prevMeta,
                        returnedItems: {
                            items: updates.map((u) => ({ orderItemId: u.id, returnedQty: u.qty })),
                            units: updates.reduce((t, u) => t + u.qty, 0),
                            by,
                            at: new Date().toISOString(),
                        },
                    },
                },
            }),
        ]);
        return successResponse(res, 'Returned items saved', { units: updates.reduce((t, u) => t + u.qty, 0) });
    } catch (error) {
        console.error('saveReturnedItems error:', error);
        return errorResponse(res, error.message || 'Failed to save returned items', 500);
    }
};

/**
 * Admin enters / corrects what the courier actually paid for a parcel
 * POST /api/shipments/settlement/:id  { outcome, collectedAmount, courierCharge }
 */
const updateShipmentSettlement = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { outcome } = req.body || {};
        if (!SETTLEMENT_OUTCOMES.includes(outcome)) {
            return errorResponse(res, `outcome must be one of ${SETTLEMENT_OUTCOMES.join(', ')}`, 400);
        }
        const collectedAmount = toAmount(req.body.collectedAmount);
        const courierCharge = toAmount(req.body.courierCharge);
        if (collectedAmount !== null && collectedAmount < 0) return errorResponse(res, 'Collected amount cannot be negative', 400);
        if (courierCharge !== null && courierCharge < 0) return errorResponse(res, 'Courier charge cannot be negative', 400);

        const shipment = await prisma.shipment.findUnique({ where: { id } });
        if (!shipment) return errorResponse(res, 'Shipment not found', 404);
        if (!['Delivered', 'PartialDelivered', 'Returned', 'Cancelled'].includes(shipment.status)) {
            return errorResponse(res, 'Settlement can be set only after the courier has delivered or returned the parcel', 409);
        }
        if (['DELIVERED', 'PARTIAL'].includes(outcome) && ['Returned', 'Cancelled'].includes(shipment.status)) {
            return errorResponse(res, 'A returned parcel cannot be settled as delivered', 409);
        }
        if (['PAID_RETURN', 'UNPAID_RETURN'].includes(outcome) && shipment.status === 'Delivered') {
            return errorResponse(res, 'This parcel was delivered. Use Sale Return for a later return.', 409);
        }

        const updated = await prisma.$transaction(async (tx) => {
            const order = await tx.onlineOrder.findUnique({ where: { id: shipment.orderId }, select: { shippingCost: true, grandTotal: true } });
            const fallback = outcome === 'PAID_RETURN' ? toAmount(order?.shippingCost) || 0
                : outcome === 'UNPAID_RETURN' ? 0 : toAmount(order?.grandTotal) || 0;
            const manual = {
                outcome,
                collectedAmount: collectedAmount ?? fallback,
                // only what the admin typed; a courier-reported charge always wins
                courierCharge,
                needsReview: false,
            };
            const fields = await applyCourierSettlement(tx, shipment, { rawStatus: shipment.courierStatus, normalizedStatus: shipment.status, raw: null, manual });
            return tx.shipment.update({ where: { id }, data: fields });
        }, { timeout: 20000 });

        return successResponse(res, 'Courier settlement saved', { shipment: updated });
    } catch (error) {
        console.error('updateShipmentSettlement error:', error);
        return errorResponse(res, error.message || 'Failed to save settlement', 500);
    }
};

const createShipment = async (req, res) => {
    try {
        const {
            orderId,
            courier = 'STEADFAST',
            deliveryType = 0,
            note = '',
            codAmountOverride = null
        } = req.body;

        if (!orderId) {
            return errorResponse(res, "Order ID is required.", 400);
        }

        const orderIdInt = parseInt(orderId);

        // Fetch the order with customer and shipping address
        const order = await prisma.onlineOrder.findUnique({
            where: { id: orderIdInt },
            include: {
                customer: true,
                shippingAddress: true,
                orderItems: {
                    include: {
                        product: true
                    }
                },
                shipment: true
            }
        });

        if (!order) {
            return errorResponse(res, `Order #${orderId} not found.`, 404);
        }

        // DUPLICATE PREVENTATION: Check if shipment already exists
        if (order.shipment) {
            const isCancelled = order.shipment.status === 'Cancelled';
            if (!isCancelled) {
                return errorResponse(
                    res,
                    `Shipment already exists for Order #${order.orderNumber}. Tracking Code: ${order.shipment.trackingCode || 'N/A'}, Status: ${order.shipment.status}`,
                    400
                );
            }
        }

        // Validate shipping details
        const recipientName = order.shippingAddress?.recipientName || order.customer?.fullName || 'Customer';
        const recipientPhone = order.shippingAddress?.phoneNumber || order.customer?.phone;
        
        if (!recipientPhone) {
            return errorResponse(res, "Recipient phone number is missing in the order.", 400);
        }

        // Build full address
        let recipientAddress = '';
        if (order.shippingAddress) {
            const parts = [
                order.shippingAddress.address,
                order.shippingAddress.upazila,
                order.shippingAddress.district,
                order.shippingAddress.division
            ].filter(Boolean);
            recipientAddress = parts.join(', ');
        }

        if (!recipientAddress || recipientAddress.trim().length < 5) {
            return errorResponse(res, "Valid recipient delivery address is required for shipment dispatch.", 400);
        }

        // Compute COD amount
        let codAmount = 0;
        if (codAmountOverride !== null && codAmountOverride !== undefined && codAmountOverride !== '') {
            codAmount = Math.max(0, parseFloat(codAmountOverride));
        } else if (order.paymentMethod === 'COD') {
            // For COD, amount to collect is dueAmount (or grandTotal if dueAmount is null)
            codAmount = order.dueAmount !== null && order.dueAmount !== undefined 
                ? Math.max(0, parseFloat(order.dueAmount)) 
                : Math.max(0, parseFloat(order.grandTotal));
        } else {
            // If Prepaid or online payment, check if any remaining due exists
            codAmount = order.dueAmount ? Math.max(0, parseFloat(order.dueAmount)) : 0;
        }

        // Get courier service instance
        const courierService = getCourierService(courier);

        // Call courier API
        // only what the team typed for the courier; the order's own note is internal
        // (landing page, IP, device, upsell history) and never goes to the courier
        const deliveryNote = String(note || '').trim();
        const courierResult = await courierService.createShipment({
            invoice: order.orderNumber,
            recipientName,
            recipientPhone,
            recipientAddress,
            codAmount,
            note: deliveryNote,
            deliveryType: parseInt(deliveryType) || 0
        });

        // What the courier bills, if it says so at booking (Pathao); Steadfast reports it by webhook
        const zone = zoneOf(recipientAddress, order.shippingAddress?.district, order.shippingAddress?.city);
        const charge = chargeAtBooking(courierResult.raw, zone);

        // Persist shipment in DB using transaction
        const shipmentRecord = await prisma.$transaction(async (tx) => {
            // If a previous cancelled shipment record existed, remove or overwrite it
            if (order.shipment) {
                await tx.shipment.delete({
                    where: { id: order.shipment.id }
                });
            }

            const newShipment = await tx.shipment.create({
                data: {
                    orderId: order.id,
                    courier: courierService.courierName,
                    consignmentId: courierResult.consignmentId || null,
                    trackingCode: courierResult.trackingCode || null,
                    invoiceNumber: courierResult.invoice || order.orderNumber,
                    recipientName,
                    recipientPhone,
                    recipientAddress,
                    codAmount: codAmount,
                    courierStatus: courierResult.courierStatus || 'in_review',
                    status: courierResult.normalizedStatus || 'InReview',
                    deliveryType: parseInt(deliveryType) || 0,
                    note: deliveryNote,
                    courierCharge: charge.courierCharge,
                    metadata: { ...(courierResult.raw && typeof courierResult.raw === 'object' ? courierResult.raw : {}), chargeInfo: charge.chargeInfo }
                }
            });

            // Submitted to courier → "In Courier" (Processing is reserved for packaging)
            if (['Pending', 'Confirmed', 'Processing', 'ReadyToShip', 'ShipLater', 'Hold'].includes(order.status)) {
                await tx.onlineOrder.update({
                    where: { id: order.id },
                    data: { status: 'InCourier' }
                });
            }

            return newShipment;
        });

        return successResponse(
            res,
            "Shipment created successfully",
            shipmentRecord,
            201
        );

    } catch (error) {
        console.error("createShipment controller error:", error);
        return errorResponse(res, error.message || "Failed to create shipment", 500);
    }
};

/**
 * Sync shipment status with courier API and auto-restore stock if returned
 * POST /api/shipments/sync/:id (or by orderId)
 */
const syncShipmentStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const idInt = parseInt(id);

        // Find shipment by shipment ID or order ID
        const shipment = await prisma.shipment.findFirst({
            where: {
                OR: [
                    { id: idInt },
                    { orderId: idInt }
                ]
            },
            include: {
                order: {
                    include: {
                        orderItems: true
                    }
                }
            }
        });

        if (!shipment) {
            return errorResponse(res, "Shipment record not found.", 404);
        }

        const courierService = getCourierService(shipment.courier || 'STEADFAST');

        // Check status from courier API using available identifiers
        let statusResult;
        if (shipment.consignmentId) {
            statusResult = await courierService.getStatusByConsignmentId(shipment.consignmentId);
        } else if (shipment.trackingCode) {
            statusResult = await courierService.getStatusByTrackingCode(shipment.trackingCode);
        } else {
            statusResult = await courierService.getStatusByInvoice(shipment.invoiceNumber);
        }

        const newCourierStatus = statusResult.deliveryStatus;
        const normalizedStatus = resolveCourierStatus(shipment.status, statusResult.normalizedStatus, newCourierStatus);
        const isReturned = statusResult.isReturned;

        if (!normalizedStatus) {
            const updated = await prisma.shipment.update({ where: { id: shipment.id }, data: { courierStatus: String(newCourierStatus) } });
            return successResponse(res, `Courier reports "${newCourierStatus}". Order left as it is until the courier confirms.`, {
                shipment: updated, stockRestored: false, restoredItems: []
            });
        }

        if (isStaleShipmentUpdate(shipment.status, normalizedStatus)) {
            return successResponse(res, `Shipment is already "${shipment.status}" — older courier status "${newCourierStatus}" ignored.`, {
                shipment, stockRestored: false, restoredItems: []
            });
        }

        let stockRestoredNow = false;
        let restoredItems = [];

        // Update shipment & handle automatic stock restoration in a transaction
        const updatedShipment = await prisma.$transaction(async (tx) => {
            let isStockRestored = shipment.isStockRestored;
            let stockRestoredAt = shipment.stockRestoredAt;

            // REQUIREMENT: When a shipment is returned/received back, automatically update the related product stock
            if (isReturned && !shipment.isStockRestored) {
                console.log(`[STOCK RESTORATION] Shipment #${shipment.id} for Order #${shipment.order.orderNumber} is ${newCourierStatus}. Restoring product stock...`);
                restoredItems = await restoreOrderStockInTransaction(tx, shipment.orderId);
                isStockRestored = true;
                stockRestoredAt = new Date();
                stockRestoredNow = true;

                // Update order status to Cancelled if returned
                await tx.onlineOrder.update({
                    where: { id: shipment.orderId },
                    data: { status: normalizedStatus === 'Returned' ? 'Returned' : 'Cancelled' }
                });
            }

            await applyCourierStatusToOrder(tx, shipment.orderId, normalizedStatus);
            const settled = await applyCourierSettlement(tx, { ...shipment, isStockRestored }, { rawStatus: newCourierStatus, normalizedStatus, raw: statusResult.raw });
            if (settled.isStockRestored) stockRestoredNow = true;

            return tx.shipment.update({
                where: { id: shipment.id },
                data: {
                    courierStatus: newCourierStatus,
                    status: normalizedStatus,
                    isStockRestored,
                    stockRestoredAt,
                    ...settled
                },
                include: {
                    order: {
                        include: {
                            customer: true
                        }
                    }
                }
            });
        });

        let message = `Shipment status updated to "${newCourierStatus}".`;
        if (stockRestoredNow) {
            message += ` Parcel was marked as returned/cancelled; product inventory has been automatically restored (${restoredItems.length} items).`;
        }

        return successResponse(res, message, {
            shipment: updatedShipment,
            stockRestored: stockRestoredNow,
            restoredItems
        });

    } catch (error) {
        console.error("syncShipmentStatus controller error:", error);
        return errorResponse(res, error.message || "Failed to sync shipment status", 500);
    }
};

/**
 * Bulk sync all active shipments
 * POST /api/shipments/bulk-sync
 */
const performBulkSync = async () => {
        // Fetch active shipments (not yet Delivered and not yet Returned)
        const activeShipments = await prisma.shipment.findMany({
            where: {
                status: {
                    notIn: ['Delivered', 'Returned', 'PartialDelivered', 'Cancelled'] // final courier states
                }
            },
            orderBy: { updatedAt: 'asc' }, // oldest-checked first so every parcel gets its turn
            take: 50 // process in manageable batches
        });

        let updatedCount = 0;
        let restoredCount = 0;
        const errors = [];

        for (const shipment of activeShipments) {
            try {
                const courierService = getCourierService(shipment.courier || 'STEADFAST');
                let statusResult;

                if (shipment.consignmentId) {
                    statusResult = await courierService.getStatusByConsignmentId(shipment.consignmentId);
                } else if (shipment.trackingCode) {
                    statusResult = await courierService.getStatusByTrackingCode(shipment.trackingCode);
                } else {
                    continue;
                }

                const newCourierStatus = statusResult.deliveryStatus;
                const normalizedStatus = resolveCourierStatus(shipment.status, statusResult.normalizedStatus, newCourierStatus);
                const isReturned = statusResult.isReturned;

                if (!normalizedStatus) {
                    if (newCourierStatus && newCourierStatus !== shipment.courierStatus) {
                        await prisma.shipment.update({ where: { id: shipment.id }, data: { courierStatus: String(newCourierStatus) } });
                    }
                    continue;
                }
                if (isStaleShipmentUpdate(shipment.status, normalizedStatus)) continue;

                await prisma.$transaction(async (tx) => {
                    let isStockRestored = shipment.isStockRestored;
                    let stockRestoredAt = shipment.stockRestoredAt;

                    if (isReturned && !shipment.isStockRestored) {
                        await restoreOrderStockInTransaction(tx, shipment.orderId);
                        isStockRestored = true;
                        stockRestoredAt = new Date();
                        restoredCount++;

                        await tx.onlineOrder.update({
                            where: { id: shipment.orderId },
                            data: { status: normalizedStatus === 'Returned' ? 'Returned' : 'Cancelled' }
                        });
                    }

                    await applyCourierStatusToOrder(tx, shipment.orderId, normalizedStatus);
                    const settled = await applyCourierSettlement(tx, { ...shipment, isStockRestored }, { rawStatus: newCourierStatus, normalizedStatus, raw: statusResult.raw });
                    if (settled.isStockRestored) restoredCount++;

                    await tx.shipment.update({
                        where: { id: shipment.id },
                        data: {
                            courierStatus: newCourierStatus,
                            status: normalizedStatus,
                            isStockRestored,
                            stockRestoredAt,
                            ...settled
                        }
                    });
                });

                updatedCount++;
            } catch (err) {
                errors.push({
                    shipmentId: shipment.id,
                    orderId: shipment.orderId,
                    error: err.message
                });
            }
        }

        return {
            totalChecked: activeShipments.length,
            updatedCount,
            restoredCount,
            errors
        };
};

const bulkSyncStatus = async (req, res) => {
    try {
        const result = await performBulkSync();
        return successResponse(res, `Bulk sync complete. Updated ${result.updatedCount} shipments. ${result.restoredCount} return stock restorations performed.`, result);
    } catch (error) {
        console.error("bulkSyncStatus error:", error);
        return errorResponse(res, error.message || "Failed to bulk sync shipments", 500);
    }
};

/**
 * Get all shipments with filters and pagination
 * GET /api/shipments
 */
const getAllShipments = async (req, res) => {
    try {
        const {
            page = 1,
            limit = 20,
            search = '',
            status = 'all',
            courier = 'all',
            courierStatus = '',
            start = '',
            end = ''
        } = req.query;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const take = parseInt(limit);

        const where = {};

        // Booking date range, by Bangladesh calendar day (YYYY-MM-DD, either end may be open)
        const day = /^\d{4}-\d{2}-\d{2}$/;
        const createdAt = {};
        if (day.test(String(start))) createdAt.gte = new Date(`${start}T00:00:00.000+06:00`);
        if (day.test(String(end))) createdAt.lte = new Date(`${end}T23:59:59.999+06:00`);
        if (createdAt.gte || createdAt.lte) where.createdAt = createdAt;

        if (status && status !== 'all') {
            where.status = status;
        }

        if (courier && courier !== 'all') {
            where.courier = courier.toUpperCase();
        }

        // Exact courier status as the courier shows it ("partial_delivered",
        // "Partial Delivery", ...). Webhooks and the status API spell it
        // differently, so match both spellings, case-insensitively.
        if (courierStatus && courierStatus !== 'all') {
            const key = String(courierStatus).toLowerCase().replace(/[\s-]+/g, '_');
            const variants = [...new Set([key, key.replace(/_/g, ' '), key.replace(/_/g, '-')])];
            where.AND = [{ OR: variants.map((v) => ({ courierStatus: { equals: v, mode: 'insensitive' } })) }];
        }

        if (search) {
            where.OR = [
                { invoiceNumber: { contains: search, } },
                { trackingCode: { contains: search, } },
                { consignmentId: { contains: search, } },
                { recipientName: { contains: search, } },
                { recipientPhone: { contains: search, } }
            ];
        }

        const kpiWhere = courier && courier !== 'all' ? { courier: courier.toUpperCase() } : {};
        if (where.createdAt) kpiWhere.createdAt = where.createdAt;

        const [
            total,
            shipments,
            kpiTotal,
            kpiInTransit,
            kpiDelivered,
            kpiReturned,
            kpiRestored,
            courierStatusGroups
        ] = await Promise.all([
            prisma.shipment.count({ where }),
            prisma.shipment.findMany({
                where,
                include: {
                    order: {
                        select: {
                            id: true,
                            orderNumber: true,
                            orderDate: true,
                            totalAmount: true,
                            grandTotal: true,
                            paidAmount: true,
                            dueAmount: true,
                            status: true,
                            paymentMethod: true,
                            paymentStatus: true,
                            customer: {
                                select: {
                                    id: true,
                                    fullName: true,
                                    phone: true,
                                    email: true
                                }
                            },
                            orderItems: {
                                select: {
                                    id: true,
                                    quantity: true,
                                    unitPrice: true,
                                    lineTotal: true,
                                    product: {
                                        select: {
                                            id: true,
                                            productName: true,
                                            sku: true
                                        }
                                    }
                                }
                            }
                        }
                    }
                },
                orderBy: { createdAt: 'desc' },
                skip,
                take
            }),
            prisma.shipment.count({ where: kpiWhere }),
            prisma.shipment.count({
                where: {
                    ...kpiWhere,
                    status: { in: ['Pending', 'InReview', 'Dispatched', 'InTransit', 'Hold'] }
                }
            }),
            prisma.shipment.count({
                where: {
                    ...kpiWhere,
                    status: 'Delivered'
                }
            }),
            prisma.shipment.count({
                where: {
                    ...kpiWhere,
                    status: { in: ['Returned', 'Cancelled'] }
                }
            }),
            prisma.shipment.count({
                where: {
                    ...kpiWhere,
                    isStockRestored: true
                }
            }),
            prisma.shipment.groupBy({
                by: ['courierStatus'],
                where: kpiWhere,
                _count: { _all: true }
            })
        ]);

        // { partial_delivered: 3, delivered: 12, ... } keyed the same way as the filter
        const courierStatusCounts = {};
        for (const g of courierStatusGroups) {
            const key = String(g.courierStatus || 'pending').toLowerCase().trim().replace(/[\s-]+/g, '_');
            courierStatusCounts[key] = (courierStatusCounts[key] || 0) + g._count._all;
        }

        return successResponse(res, "Shipments retrieved successfully", {
            shipments,
            kpis: {
                totalShipments: kpiTotal,
                inTransit: kpiInTransit,
                delivered: kpiDelivered,
                returned: kpiReturned,
                stockRestored: kpiRestored
            },
            courierStatusCounts,
            pagination: {
                currentPage: parseInt(page),
                limit: parseInt(limit),
                totalItems: total,
                totalPages: Math.ceil(total / parseInt(limit))
            }
        });

    } catch (error) {
        console.error("getAllShipments error:", error);
        return errorResponse(res, error.message || "Failed to fetch shipments", 500);
    }
};

/**
 * Admin Action: Mark a shipment / parcel as Delivered (Product Received by customer)
 * POST /api/shipments/deliver/:id
 */
const markProductDelivered = async (req, res) => {
    try {
        const { id } = req.params;
        const shipmentId = parseInt(id);

        if (!shipmentId) {
            return errorResponse(res, "Valid shipment ID is required.", 400);
        }

        const shipment = await prisma.shipment.findUnique({
            where: { id: shipmentId },
            include: { order: true }
        });

        if (!shipment) {
            return errorResponse(res, "Shipment record not found.", 404);
        }

        const result = await prisma.$transaction(async (tx) => {
            const updatedShipment = await tx.shipment.update({
                where: { id: shipmentId },
                data: {
                    status: 'Delivered',
                    courierStatus: 'delivered'
                },
                include: {
                    order: {
                        include: {
                            customer: true
                        }
                    }
                }
            });

            const orderUpdate = {
                status: 'Delivered'
            };

            if (shipment.order && shipment.order.paymentMethod === 'COD') {
                orderUpdate.paymentStatus = 'Paid';
                orderUpdate.paidAmount = shipment.order.grandTotal;
                orderUpdate.dueAmount = 0;
            }

            if (shipment.orderId) {
                await tx.onlineOrder.update({
                    where: { id: shipment.orderId },
                    data: orderUpdate
                });
            }

            return updatedShipment;
        });

        return successResponse(
            res,
            `Order #${shipment.order?.orderNumber || shipment.invoiceNumber} successfully marked as Product Delivered.`,
            result
        );

    } catch (error) {
        console.error("markProductDelivered error:", error);
        return errorResponse(res, error.message || "Failed to mark product delivered", 500);
    }
};

/**
 * Admin Action: Mark a shipment as Return Received with Duplicate-Prevention Safeguards
 * Restores product and variant inventory atomically inside a transaction
 * POST /api/shipments/return-received/:id
 */
const markReturnReceived = async (req, res) => {
    try {
        const { id } = req.params;
        const shipmentId = parseInt(id);

        if (!shipmentId) {
            return errorResponse(res, "Valid shipment ID is required.", 400);
        }

        const shipment = await prisma.shipment.findUnique({
            where: { id: shipmentId },
            include: {
                order: {
                    include: {
                        customer: true,
                        orderItems: {
                            include: {
                                product: true,
                                productVariant: true
                            }
                        }
                    }
                }
            }
        });

        if (!shipment) {
            return errorResponse(res, "Shipment record not found.", 404);
        }

        // DUPLICATE SAFEGUARD: Check if stock was already restored
        if (shipment.isStockRestored) {
            return successResponse(
                res,
                `Stock for Order #${shipment.order?.orderNumber || shipment.invoiceNumber} was already restored on ${new Date(shipment.stockRestoredAt).toLocaleString()}. Duplicate restoration prevented.`,
                {
                    shipment,
                    alreadyRestored: true,
                    restoredItems: []
                }
            );
        }

        // Perform stock restoration and status update atomically in a database transaction
        const result = await prisma.$transaction(async (tx) => {
            const freshShipment = await tx.shipment.findUnique({
                where: { id: shipmentId }
            });

            if (freshShipment.isStockRestored) {
                return {
                    shipment: freshShipment,
                    alreadyRestored: true,
                    restoredItems: []
                };
            }

            // Atomically increment inventory quantities for products and variants
            const restoredItems = await restoreOrderStockInTransaction(tx, shipment.orderId);

            // Update shipment record
            const updatedShipment = await tx.shipment.update({
                where: { id: shipmentId },
                data: {
                    status: 'Returned',
                    courierStatus: 'return_received',
                    isStockRestored: true,
                    stockRestoredAt: new Date()
                },
                include: {
                    order: {
                        include: {
                            customer: true
                        }
                    }
                }
            });

            // Parcel physically came back → order is Returned
            if (shipment.orderId) {
                await tx.onlineOrder.update({
                    where: { id: shipment.orderId },
                    data: { status: 'Returned' }
                });
                await syncFollowUpForOrderStatus(tx, shipment.orderId, 'Returned');
            }

            return {
                shipment: updatedShipment,
                alreadyRestored: false,
                restoredItems
            };
        });

        return successResponse(
            res,
            `Return received successfully! Inventory stock has been restored for ${result.restoredItems.length} item(s).`,
            result
        );

    } catch (error) {
        console.error("markReturnReceived error:", error);
        return errorResponse(res, error.message || "Failed to process return received", 500);
    }
};

/**
 * Get orders with their shipment details for Courier Dispatch Management Table
 * GET /api/shipments/orders
 */
const getShipmentOrders = async (req, res) => {
    try {
        const {
            page = 1,
            limit = 50,
            search = '',
            shipmentFilter = 'all', // all | created | pending
            paymentMethod = 'all'
        } = req.query;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const take = parseInt(limit);

        const where = {};

        if (paymentMethod && paymentMethod !== 'all') {
            where.paymentMethod = paymentMethod;
        }

        if (shipmentFilter === 'created') {
            where.shipment = { isNot: null };
        } else if (shipmentFilter === 'pending') {
            where.shipment = null;
        }

        if (search) {
            where.OR = [
                { orderNumber: { contains: search, } },
                { customer: { fullName: { contains: search, } } },
                { customer: { phone: { contains: search, } } },
                { shippingAddress: { phoneNumber: { contains: search, } } },
                { shipment: { trackingCode: { contains: search, } } },
                { shipment: { consignmentId: { contains: search, } } }
            ];
        }

        const [total, orders, stats] = await Promise.all([
            prisma.onlineOrder.count({ where }),
            prisma.onlineOrder.findMany({
                where,
                include: {
                    customer: {
                        select: {
                            id: true,
                            fullName: true,
                            phone: true,
                            email: true
                        }
                    },
                    shippingAddress: true,
                    shipment: true,
                    orderItems: {
                        select: {
                            id: true,
                            quantity: true,
                            unitPrice: true,
                            product: {
                                select: {
                                    id: true,
                                    productName: true,
                                    sku: true
                                }
                            }
                        }
                    }
                },
                orderBy: { createdAt: 'desc' },
                skip,
                take
            }),
            prisma.$transaction([
                prisma.onlineOrder.count(),
                prisma.onlineOrder.count({ where: { paymentMethod: 'COD' } }),
                prisma.onlineOrder.count({ where: { paymentMethod: { not: 'COD' } } }),
                prisma.shipment.count(),
                prisma.onlineOrder.count({ where: { shipment: null } }),
                prisma.shipment.count({ where: { status: 'Returned' } })
            ])
        ]);

        return successResponse(res, "Orders with shipment status retrieved", {
            orders,
            kpis: {
                totalOrders: stats[0],
                codOrders: stats[1],
                prepaidOrders: stats[2],
                shipmentCreated: stats[3],
                pendingShipment: stats[4],
                returnedCount: stats[5]
            },
            pagination: {
                currentPage: parseInt(page),
                limit: parseInt(limit),
                totalItems: total,
                totalPages: Math.ceil(total / parseInt(limit))
            }
        });

    } catch (error) {
        console.error("getShipmentOrders error:", error);
        return errorResponse(res, error.message || "Failed to fetch orders for dispatch", 500);
    }
};

/**
 * Get current courier account balance
 * GET /api/shipments/balance
 */
const getCourierBalance = async (req, res) => {
    try {
        const { courier = 'STEADFAST' } = req.query;
        // Not an error when the store simply hasn't connected Steadfast yet
        if (String(courier).toUpperCase() === 'STEADFAST' && !courierConfig.isConfigured('steadfast')) {
            return successResponse(res, "Steadfast API credentials are not configured", { configured: false, balance: null });
        }
        const courierService = getCourierService(courier);
        const balanceData = await courierService.getBalance();
        return successResponse(res, "Balance fetched successfully", balanceData);
    } catch (error) {
        console.error("getCourierBalance error:", error);
        return errorResponse(res, error.message || "Failed to get courier balance", 500);
    }
};

/**
 * Fraud check for a phone number: delivery history across all configured couriers,
 * the store's own orders and its fake reports. ?refresh=1 skips the cache.
 * GET /api/shipments/fraud-check/:phone
 */
const checkFraud = async (req, res) => {
    try {
        const refresh = ['1', 'true'].includes(String(req.query.refresh || ''));
        const data = await fraudCheck.checkPhone(req.params.phone, { refresh });
        return successResponse(res, "Fraud check complete", data);
    } catch (error) {
        console.error("checkFraud error:", error.message);
        return errorResponse(res, error.message || "Failed to perform fraud check", error.status || 500);
    }
};

/**
 * Saved results for many numbers, for the order and follow-up list badges.
 * checkMissing=true checks numbers without a recent result in the background.
 * POST /api/shipments/fraud-check/cached  { phones: [], checkMissing? }
 */
const getCachedFraudChecks = async (req, res) => {
    try {
        const data = await fraudCheck.cachedSummaries(req.body?.phones, { checkMissing: Boolean(req.body?.checkMissing) });
        return successResponse(res, "Cached fraud checks", data);
    } catch (error) {
        console.error("getCachedFraudChecks error:", error.message);
        return errorResponse(res, error.message || "Failed to load fraud checks", 500);
    }
};

/**
 * Report a number as fake / fraud
 * POST /api/shipments/fraud-reports  { phone, reason, orderId? }
 */
const createFraudReport = async (req, res) => {
    try {
        const report = await fraudCheck.addReport({
            phone: req.body?.phone,
            reason: req.body?.reason,
            orderId: req.body?.orderId,
            reportedBy: req.user?.name || req.user?.email || null,
        });
        return successResponse(res, "Number reported", report, 201);
    } catch (error) {
        console.error("createFraudReport error:", error.message);
        return errorResponse(res, error.message || "Failed to report number", error.status || 500);
    }
};

/**
 * DELETE /api/shipments/fraud-reports/:id
 */
const deleteFraudReport = async (req, res) => {
    try {
        await fraudCheck.removeReport(req.params.id);
        return successResponse(res, "Report removed", null);
    } catch (error) {
        console.error("deleteFraudReport error:", error.message);
        return errorResponse(res, "Report not found", 404);
    }
};

/**
 * Couriers the fraud check can use (set up in Courier Setup)
 * GET /api/shipments/fraud-settings
 */
const getFraudSettings = async (req, res) => {
    try {
        await courierConfig.load();
        return successResponse(res, "Courier connections", fraudCheck.connections());
    } catch (error) {
        console.error("getFraudSettings error:", error.message);
        return errorResponse(res, error.message || "Failed to load courier connections", error.status || 500);
    }
};

/**
 * Courier API settings (admin panel -> Courier -> Courier Setup). Secrets never leave the server.
 * GET    /api/shipments/courier-settings
 * PUT    /api/shipments/courier-settings/:courier        field values; a blank secret keeps the saved one
 * POST   /api/shipments/courier-settings/:courier/test
 * DELETE /api/shipments/courier-settings/:courier
 */
/** GET /api/shipments/courier-status: set up or not, per courier (no keys) */
const getCourierStatus = async (req, res) => {
    try {
        return successResponse(res, "Courier status", await courierConfig.status());
    } catch (error) {
        console.error("getCourierStatus error:", error.message);
        return errorResponse(res, error.message || "Failed to load courier status", error.status || 500);
    }
};

const getCourierSettings = async (req, res) => {
    try {
        return successResponse(res, "Courier settings", await courierConfig.list());
    } catch (error) {
        console.error("getCourierSettings error:", error.message);
        return errorResponse(res, error.message || "Failed to load courier settings", error.status || 500);
    }
};

const saveCourierSetting = async (req, res) => {
    try {
        const result = await courierConfig.save(req.params.courier, req.body || {});
        const settings = await courierConfig.list();
        return successResponse(res, result.ok === false ? `Saved, but the test failed: ${result.message}` : "Saved", { result, settings });
    } catch (error) {
        console.error("saveCourierSetting error:", error.message);
        return errorResponse(res, error.message || "Failed to save", error.status || 500);
    }
};

const revealCourierSecret = async (req, res) => {
    try {
        const value = await courierConfig.reveal(req.params.courier, req.params.field);
        console.log(`[courier-config] ${req.params.courier}.${req.params.field} viewed by ${req.user?.email || req.user?.id || 'admin'}`);
        res.set('Cache-Control', 'no-store');
        return successResponse(res, "Secret", { value });
    } catch (error) {
        console.error("revealCourierSecret error:", error.message);
        return errorResponse(res, error.message || "Could not read the saved value", error.status || 500);
    }
};

const testCourierSetting = async (req, res) => {
    try {
        const result = await courierConfig.test(req.params.courier);
        const settings = await courierConfig.list();
        return successResponse(res, result.ok ? "Connected" : result.message, { result, settings });
    } catch (error) {
        console.error("testCourierSetting error:", error.message);
        return errorResponse(res, error.message || "Test failed", error.status || 500);
    }
};

const deleteCourierSetting = async (req, res) => {
    try {
        await courierConfig.remove(req.params.courier);
        return successResponse(res, "Removed", await courierConfig.list());
    } catch (error) {
        console.error("deleteCourierSetting error:", error.message);
        return errorResponse(res, error.message || "Failed to disconnect", error.status || 500);
    }
};

/**
 * Webhook handler for Steadfast push updates
 * POST /api/shipments/webhook
 *
 * From the Steadfast webhook docs:
 *  - Headers: Authorization: Bearer <auth token>, X-Signature: hex HMAC-SHA256 of the raw body
 *    keyed with the auth token, Idempotency-Key (same value on every retry of one event).
 *  - Any 2xx is success. 5xx / no answer is retried after 30 s and 2 min; a 4xx is NOT retried,
 *    so a 4xx loses the event: only answer 4xx when the request really is not from Steadfast.
 *  - Events (notification_type): delivery_status, tracking_update, consignment_update,
 *    return_list_accepted, payment_request, cancel_request, return_request, pickup_request, user_update.
 * The auth token is the "Webhook Auth Token" in Courier -> Courier Setup.
 */
// Steadfast expects { status: "success", message } with HTTP 200
const ack = (message) => ({ status: 'success', success: true, message });

// Idempotency-Key of events already handled (retries are at most minutes apart; keep a day)
const handledWebhookKeys = new Map();
const WEBHOOK_KEY_TTL_MS = 24 * 60 * 60 * 1000;
const rememberWebhookKey = (key) => {
    if (!key) return;
    const now = Date.now();
    handledWebhookKeys.set(key, now);
    if (handledWebhookKeys.size > 5000) {
        for (const [k, at] of handledWebhookKeys) if (now - at > WEBHOOK_KEY_TTL_MS) handledWebhookKeys.delete(k);
    }
};
const webhookKeyHandled = (key) => {
    const at = key && handledWebhookKeys.get(key);
    return Boolean(at && Date.now() - at < WEBHOOK_KEY_TTL_MS);
};
const safeEqual = (a, b) => {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Is this request really from Steadfast? (no token set -> accepted, like before) */
const verifySteadfastWebhook = (req) => {
    const token = courierConfig.get('steadfast').webhookToken;
    if (!token) return { ok: true };
    const signature = String(req.get('X-Signature') || '').trim().toLowerCase();
    if (signature) {
        const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
        const expected = crypto.createHmac('sha256', token).update(raw).digest('hex');
        return safeEqual(signature, expected) ? { ok: true } : { ok: false, message: 'Invalid webhook signature' };
    }
    const bearer = String(req.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    return bearer && safeEqual(bearer, token) ? { ok: true } : { ok: false, message: 'Unauthorized webhook' };
};

const findShipmentForWebhook = (payload, include) => {
    const consignmentId = payload.consignment_id || payload.cid;
    const trackingCode = payload.tracking_code || payload.tracking_id;
    const invoice = payload.invoice;
    const OR = [
        ...(consignmentId ? [{ consignmentId: String(consignmentId) }] : []),
        ...(trackingCode ? [{ trackingCode: String(trackingCode) }] : []),
        ...(invoice ? [{ invoiceNumber: String(invoice) }] : []),
    ];
    if (!OR.length) return null;
    return prisma.shipment.findFirst({ where: { OR }, ...(include ? { include } : {}) });
};

const handleWebhook = async (req, res) => {
    try {
        const check = verifySteadfastWebhook(req);
        if (!check.ok) {
            console.warn(`[STEADFAST WEBHOOK] Rejected: ${check.message}`);
            return res.status(401).json({ status: 'error', success: false, message: check.message });
        }

        const idemKey = String(req.get('Idempotency-Key') || '').trim();
        if (webhookKeyHandled(idemKey)) {
            return res.status(200).json(ack('Already handled'));
        }
        const done = (message) => {
            rememberWebhookKey(idemKey);
            return res.status(200).json(ack(message));
        };

        const payload = req.body && typeof req.body === 'object' ? req.body : {};
        console.log("[STEADFAST WEBHOOK RECEIVED]:", JSON.stringify(payload));

        const deliveryStatus = payload.status || payload.delivery_status;
        const type = payload.notification_type || (deliveryStatus ? 'delivery_status' : '');

        if (type === 'tracking_update') {
            // A new tracking step: keep the latest message on the shipment
            const shipment = await findShipmentForWebhook(payload);
            if (shipment && payload.tracking_message) {
                const prev = shipment.metadata && typeof shipment.metadata === 'object' ? shipment.metadata : {};
                await prisma.shipment.update({
                    where: { id: shipment.id },
                    data: { metadata: { ...prev, tracking_message: String(payload.tracking_message), tracking_updated_at: payload.updated_at || new Date().toISOString() } },
                });
            }
            return done('Tracking update received.');
        }
        if (type && type !== 'delivery_status') {
            // consignment_update, payment_request, return_request, ...: nothing to change on the order
            return done(`${type} received.`);
        }
        if (!deliveryStatus) {
            // Not retried by Steadfast, and nothing to do with it: acknowledge
            console.warn('[STEADFAST WEBHOOK] No status and no known notification_type:', payload);
            return done('Nothing to do.');
        }

        const shipment = await findShipmentForWebhook(payload, { order: true });

        if (!shipment) {
            console.warn("[STEADFAST WEBHOOK] No matching shipment found for payload:", payload);
            return done("Webhook acknowledged, no matching shipment.");
        }

        const courierService = getCourierService('STEADFAST');
        const normalizedStatus = resolveCourierStatus(shipment.status, courierService.normalizeStatus(deliveryStatus), deliveryStatus);
        const isReturned = courierService.isReturnedStatus(deliveryStatus);

        if (!normalizedStatus) {
            // "unknown": keep the courier's word for it, don't move the order
            await prisma.shipment.update({ where: { id: shipment.id }, data: { courierStatus: String(deliveryStatus) } });
            return done("Status recorded; order unchanged until the courier confirms");
        }

        if (isStaleShipmentUpdate(shipment.status, normalizedStatus)) {
            console.log(`[STEADFAST WEBHOOK] Ignored stale "${deliveryStatus}" for shipment #${shipment.id} (already ${shipment.status})`);
            return done("Stale status ignored");
        }

        await prisma.$transaction(async (tx) => {
            let isStockRestored = shipment.isStockRestored;
            let stockRestoredAt = shipment.stockRestoredAt;

            // Auto-restore stock if returned and not previously restored
            if (isReturned && !shipment.isStockRestored) {
                console.log(`[STEADFAST WEBHOOK] Shipment #${shipment.id} returned. Restoring stock...`);
                await restoreOrderStockInTransaction(tx, shipment.orderId);
                isStockRestored = true;
                stockRestoredAt = new Date();

                await tx.onlineOrder.update({
                    where: { id: shipment.orderId },
                    data: { status: normalizedStatus === 'Returned' ? 'Returned' : 'Cancelled' }
                });
            }

            await applyCourierStatusToOrder(tx, shipment.orderId, normalizedStatus);
            const settled = await applyCourierSettlement(tx, { ...shipment, isStockRestored }, { rawStatus: deliveryStatus, normalizedStatus, raw: payload });

            await tx.shipment.update({
                where: { id: shipment.id },
                data: {
                    courierStatus: deliveryStatus,
                    status: normalizedStatus,
                    isStockRestored,
                    stockRestoredAt,
                    ...settled
                }
            });
        });

        return done("Webhook received successfully.");

    } catch (error) {
        console.error("handleWebhook error:", error);
        return res.status(500).json({ status: 'error', success: false, message: error.message });
    }
};

module.exports = {
    restoreOrderStockInTransaction,
    performBulkSync,
    createShipment,
    syncShipmentStatus,
    bulkSyncStatus,
    getAllShipments,
    getShipmentOrders,
    getCourierBalance,
    checkFraud,
    getCachedFraudChecks,
    createFraudReport,
    deleteFraudReport,
    getFraudSettings,
    getCourierStatus,
    getCourierSettings,
    revealCourierSecret,
    saveCourierSetting,
    testCourierSetting,
    deleteCourierSetting,
    handleWebhook,
    markProductDelivered,
    markReturnReceived,
    updateShipmentSettlement,
    saveReturnedItems,
    getPartialPending,
    classifyCourierOutcome
};

