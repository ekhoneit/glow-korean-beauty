// Delivery-charge profit: what customers paid for delivery vs what the courier billed.
// e.g. customer paid ৳80, Steadfast billed ৳60 (+1% COD) → the rest is the store's.
const prisma = require("../utils/db.js");
const { successResponse } = require("../utils/responseHandler");
const { helpers } = require("./inventoryController");
const { ZONES, zoneOf } = require("../services/courier/courierCharge");

const { range, round2, num, handle } = helpers;

const RETURNED = ["Returned", "Cancelled"];
const SETTLED = ["Delivered", "PartialDelivered", ...RETURNED];

/** Group a shipment: delivered | returned | inTransit */
const stageOf = (s) => {
    const outcome = s.metadata?.settlement?.outcome;
    if (outcome === "PAID_RETURN" || outcome === "UNPAID_RETURN" || RETURNED.includes(s.status)) return "returned";
    if (outcome === "DELIVERED" || outcome === "PARTIAL" || s.status === "Delivered" || s.status === "PartialDelivered") return "delivered";
    return "inTransit";
};

// GET /api/accounting/reports/delivery-margin?start&end&courier&stage
exports.getDeliveryMargin = async (req, res) => {
    try {
        const { where: createdAt } = range(req.query);
        const courier = ["STEADFAST", "PATHAO"].includes(String(req.query.courier || "").toUpperCase()) ? String(req.query.courier).toUpperCase() : null;
        const shipments = await prisma.shipment.findMany({
            where: { ...(createdAt ? { createdAt } : {}), ...(courier ? { courier } : {}) },
            select: {
                id: true, courier: true, consignmentId: true, trackingCode: true, status: true, courierStatus: true, createdAt: true,
                recipientName: true, recipientAddress: true, codAmount: true, courierCharge: true, metadata: true,
                order: {
                    select: {
                        id: true, orderNumber: true, shippingCost: true, paidAmount: true, advanceAmount: true,
                        shippingAddress: { select: { district: true, city: true } },
                    },
                },
            },
            orderBy: { createdAt: "desc" },
            take: 5000,
        });

        const rows = shipments.map((s) => {
            const stage = stageOf(s);
            const charged = round2(num(s.order?.shippingCost));
            // a returned parcel earns only what the customer actually paid (advance / return fee)
            const customerPaid = stage === "returned" ? round2(num(s.order?.paidAmount)) : charged;
            const info = s.metadata?.chargeInfo || null;
            const courierCharge = s.courierCharge === null || s.courierCharge === undefined ? null : round2(num(s.courierCharge));
            const known = courierCharge !== null && (courierCharge > 0 || ["courier", "manual", "booking"].includes(info?.source));
            const chargeSource = known ? info?.source || (SETTLED.includes(s.status) ? "courier" : "booking") : "unknown";
            const zone = info?.zone || zoneOf(s.recipientAddress, s.order?.shippingAddress?.district, s.order?.shippingAddress?.city);
            return {
                id: s.id,
                orderId: s.order?.id,
                orderNumber: s.order?.orderNumber,
                courier: s.courier,
                consignmentId: s.consignmentId,
                trackingCode: s.trackingCode,
                status: s.status,
                stage,
                createdAt: s.createdAt,
                recipientName: s.recipientName,
                zone,
                zoneLabel: ZONES[zone] || zone,
                codAmount: round2(num(s.codAmount)),
                customerCharge: charged,
                customerPaid,
                courierCharge: known ? courierCharge : null,
                chargeSource,
                margin: known ? round2(customerPaid - courierCharge) : null,
            };
        });

        const stage = ["delivered", "returned", "inTransit"].includes(req.query.stage) ? req.query.stage : null;
        const list = stage ? rows.filter((r) => r.stage === stage) : rows;

        const sumUp = (items) => {
            const k = items.filter((r) => r.courierCharge !== null);
            return {
                parcels: items.length,
                withCharge: k.length,
                actual: k.filter((r) => r.chargeSource !== "estimate").length,
                customerPaid: round2(k.reduce((t, r) => t + r.customerPaid, 0)),
                courierCharge: round2(k.reduce((t, r) => t + r.courierCharge, 0)),
                margin: round2(k.reduce((t, r) => t + r.margin, 0)),
            };
        };
        const groupBy = (key, labelOf) =>
            [...new Set(list.map((r) => r[key]))].map((v) => ({ key: v, label: labelOf ? labelOf(v) : v, ...sumUp(list.filter((r) => r[key] === v)) }));

        return successResponse(res, {
            success: true,
            data: list,
            totals: sumUp(list),
            byStage: ["delivered", "returned", "inTransit"].map((k) => ({ key: k, ...sumUp(rows.filter((r) => r.stage === k)) })),
            byCourier: groupBy("courier", (c) => (c === "STEADFAST" ? "Steadfast" : c === "PATHAO" ? "Pathao" : c)),
            byZone: groupBy("zone", (z) => ZONES[z] || z),
        });
    } catch (err) {
        return handle(res, err, "delivery margin");
    }
};
