#!/usr/bin/env node
/**
 * Steadfast webhook test harness
 * ------------------------------------------------------------------
 * Steadfast has no sandbox and no API to change a parcel's status, so this
 * script plays the part of Steadfast: it sends the same POST requests their
 * webhook sends to /api/shipments/webhook and checks what our system did.
 *
 * For every scenario it creates a throw-away order + Steadfast shipment
 * (invoice "WHTEST-..."), takes 1 unit of stock like a real checkout,
 * pushes a status sequence and checks shipment, order, payment, stock,
 * settlement and follow-up after every step. Everything it created is
 * deleted at the end and stock is put back, even if a check fails.
 *
 * Usage (server must be running):
 *   npm run test:steadfast
 *   WEBHOOK_URL=https://api.example.com/api/shipments/webhook npm run test:steadfast
 * If STEADFAST_WEBHOOK_TOKEN is set in .env the script sends it as the
 * Bearer token (and also checks that a wrong token is rejected).
 */
require('dotenv').config();
const prisma = require('../src/utils/db.js');

const PORT = process.env.PORT || 5010;
const WEBHOOK_URL = process.env.WEBHOOK_URL || `http://localhost:${PORT}/api/shipments/webhook`;
const TOKEN = process.env.STEADFAST_WEBHOOK_TOKEN || '';
const TAG = `WHTEST-${Date.now().toString(36).toUpperCase()}`;
const SHIP_FEE = 60;

const created = { orders: [], customerId: null, stockTaken: new Map() };
let pass = 0;
let fail = 0;
const failures = [];

const num = (v) => (v === null || v === undefined ? null : Number(v));
const check = (label, actual, expected) => {
    const ok = typeof expected === 'function' ? expected(actual) : actual === expected;
    if (ok) {
        pass++;
        console.log(`    \x1b[32m✓\x1b[0m ${label}`);
    } else {
        fail++;
        const msg = `${label}: got ${JSON.stringify(actual)}${typeof expected === 'function' ? '' : `, expected ${JSON.stringify(expected)}`}`;
        failures.push(msg);
        console.log(`    \x1b[31m✗ ${msg}\x1b[0m`);
    }
};

/** POST a payload exactly the way Steadfast does. */
async function send(payload, { token = TOKEN } = {}) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(WEBHOOK_URL, { method: 'POST', headers, body: JSON.stringify(payload) });
    let body = null;
    try { body = await res.json(); } catch { /* not json */ }
    return { status: res.status, body };
}

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
/** Steadfast "delivery_status" notification */
const deliveryStatus = (ship, status, { cod, charge = SHIP_FEE, byInvoiceOnly = false } = {}) => ({
    notification_type: 'delivery_status',
    ...(byInvoiceOnly ? {} : { consignment_id: Number(ship.consignmentId) }),
    invoice: ship.invoiceNumber,
    cod_amount: cod,
    status,
    delivery_charge: charge,
    tracking_message: `Test: parcel is now ${status}`,
    updated_at: stamp(),
});
/** Steadfast "tracking_update" notification (no status) */
const trackingUpdate = (ship, message) => ({
    notification_type: 'tracking_update',
    consignment_id: Number(ship.consignmentId),
    invoice: ship.invoiceNumber,
    tracking_message: message,
    updated_at: stamp(),
});

let product;
let seq = 0;

/** A fresh InCourier COD order with a Steadfast shipment, like after "Send to Steadfast". */
async function makeParcel(name, { followUp = false } = {}) {
    seq++;
    const price = Number(product.price) || 1000;
    const grand = price + SHIP_FEE;
    const orderNumber = `${TAG}-${seq}`;

    const order = await prisma.onlineOrder.create({
        data: {
            orderNumber,
            customerId: created.customerId,
            status: 'InCourier',
            paymentMethod: 'COD',
            paymentStatus: 'Unpaid',
            totalAmount: price,
            shippingCost: SHIP_FEE,
            grandTotal: grand,
            paidAmount: 0,
            dueAmount: grand,
            note: `Steadfast webhook test: ${name}`,
            orderItems: {
                create: [{ productId: product.id, quantity: 1, unitPrice: price, lineTotal: price }],
            },
        },
    });
    created.orders.push(order.id);
    // checkout takes stock
    await prisma.product.update({ where: { id: product.id }, data: { quantity: { decrement: 1 } } });
    created.stockTaken.set(order.id, 1);

    const consignmentId = String(900000000 + Math.floor(Math.random() * 99999999));
    const shipment = await prisma.shipment.create({
        data: {
            orderId: order.id,
            courier: 'STEADFAST',
            consignmentId,
            trackingCode: `${TAG}-TRK-${seq}`,
            invoiceNumber: orderNumber,
            recipientName: 'Webhook Test',
            recipientPhone: '01700000000',
            recipientAddress: 'Test address, Dhaka',
            codAmount: grand,
            courierStatus: 'in_review',
            status: 'InReview',
        },
    });

    if (followUp) {
        await prisma.followUpTask.create({
            data: {
                taskCode: `${TAG}-FU-${seq}`,
                bucket: 'PENDING_CONFIRMATION',
                followUpType: 'Order Confirmation',
                customerId: created.customerId,
                customerName: 'Webhook Test',
                customerPhone: '01700000000',
                orderId: order.id,
                orderNumber,
                totalAmount: grand,
            },
        });
    }
    return { order, shipment, grand, price };
}

async function state(p) {
    const s = await prisma.shipment.findUnique({ where: { id: p.shipment.id } });
    const o = await prisma.onlineOrder.findUnique({ where: { id: p.order.id } });
    const prod = await prisma.product.findUnique({ where: { id: product.id }, select: { quantity: true } });
    const fu = await prisma.followUpTask.findFirst({ where: { orderId: p.order.id } });
    return {
        shipStatus: s.status,
        courierStatus: s.courierStatus,
        restored: s.isStockRestored,
        charge: num(s.courierCharge),
        settlement: s.metadata?.settlement || null,
        orderStatus: o.status,
        payStatus: o.paymentStatus,
        paid: num(o.paidAmount),
        due: num(o.dueAmount),
        stock: prod.quantity,
        followUp: fu ? { bucket: fu.bucket, type: fu.followUpType } : null,
    };
}

async function step(p, label, payload, expect, opts) {
    console.log(`  → ${label}`);
    const r = await send(payload, opts);
    check('HTTP 200', r.status, 200);
    const st = await state(p);
    for (const [k, v] of Object.entries(expect)) check(k, k.startsWith('settlement.') ? st.settlement?.[k.split('.')[1]] ?? null : st[k], v);
    return st;
}

async function scenario(title, fn) {
    console.log(`\n\x1b[1m${title}\x1b[0m`);
    try {
        await fn();
    } catch (e) {
        fail++;
        failures.push(`${title}: crashed: ${e.message}`);
        console.log(`    \x1b[31m✗ crashed: ${e.message}\x1b[0m`);
    }
}

async function main() {
    console.log(`Steadfast webhook test → ${WEBHOOK_URL}  (tag ${TAG})`);
    console.log(TOKEN ? 'Bearer token: set' : 'Bearer token: NOT set (STEADFAST_WEBHOOK_TOKEN). Anyone can post to the webhook.');

    product = await prisma.product.findFirst({
        where: { quantity: { gte: 20 }, productType: { not: 'combo' }, productVariants: { none: {} } },
        orderBy: { id: 'asc' },
    });
    if (!product) throw new Error('Need a simple product (no variants) with at least 20 in stock');
    const customer = await prisma.customer.create({
        data: { customerCode: `${TAG}-C`, fullName: 'Webhook Test', phone: '01700000000' },
    });
    created.customerId = customer.id;
    console.log(`Using product #${product.id} "${product.productName}" (stock ${product.quantity})`);

    // ---------------------------------------------------------------- basics
    await scenario('1. Normal delivery: in_review → pending → Delivered', async () => {
        const p = await makeParcel('delivered');
        const base = (await state(p)).stock;
        await step(p, 'pending (approved, on the way)', deliveryStatus(p.shipment, 'pending', { cod: p.grand }), {
            shipStatus: 'Pending', orderStatus: 'InCourier',
        });
        await step(p, 'tracking_update (rider note)', trackingUpdate(p.shipment, 'Parcel reached Dhaka hub'), {
            shipStatus: 'Pending', courierStatus: 'pending',
        });
        await step(p, '"Delivered" with full COD', deliveryStatus(p.shipment, 'Delivered', { cod: p.grand }), {
            shipStatus: 'Delivered', courierStatus: 'Delivered', orderStatus: 'Delivered', payStatus: 'Paid',
            paid: p.grand, due: 0, charge: SHIP_FEE, stock: base, restored: false,
            'settlement.outcome': 'DELIVERED', 'settlement.collectedAmount': p.grand,
        });
        await step(p, 'old "pending" arrives late (must be ignored)', deliveryStatus(p.shipment, 'pending', { cod: p.grand }), {
            shipStatus: 'Delivered', orderStatus: 'Delivered',
        });
    });

    await scenario('2. Approval pending, then final: delivered_approval_pending → delivered', async () => {
        const p = await makeParcel('approval');
        await step(p, 'delivered_approval_pending', deliveryStatus(p.shipment, 'delivered_approval_pending', { cod: p.grand }), {
            shipStatus: 'Delivered', orderStatus: 'Delivered', payStatus: 'Paid',
        });
        await step(p, 'delivered', deliveryStatus(p.shipment, 'delivered', { cod: p.grand }), {
            shipStatus: 'Delivered', courierStatus: 'delivered', paid: p.grand, 'settlement.outcome': 'DELIVERED',
        });
    });

    // ---------------------------------------------------------------- returns
    await scenario('3. Paid return: customer refused, paid only the delivery fee ("Partial Delivered", COD = 60)', async () => {
        const p = await makeParcel('paid return');
        const base = (await state(p)).stock;
        await step(p, '"Partial Delivered" cod 60', deliveryStatus(p.shipment, 'Partial Delivered', { cod: SHIP_FEE }), {
            shipStatus: 'PartialDelivered', orderStatus: 'Returned', payStatus: 'Partial', paid: SHIP_FEE, due: 0,
            restored: true, stock: base + 1, charge: SHIP_FEE,
            'settlement.outcome': 'PAID_RETURN', 'settlement.collectedAmount': SHIP_FEE,
        });
        await step(p, 'partial_delivered again (retry, no double restock)', deliveryStatus(p.shipment, 'partial_delivered', { cod: SHIP_FEE }), {
            stock: base + 1, orderStatus: 'Returned',
        });
    });

    await scenario('4. Real partial delivery: customer kept part, paid 500', async () => {
        const p = await makeParcel('partial');
        const base = (await state(p)).stock;
        await step(p, 'partial_delivered cod 500', deliveryStatus(p.shipment, 'partial_delivered', { cod: 500 }), {
            shipStatus: 'PartialDelivered', orderStatus: 'Delivered', payStatus: 'Partial', paid: 500,
            due: p.grand - 500, restored: false, stock: base, 'settlement.outcome': 'PARTIAL',
        });
    });

    await scenario('5. Unpaid return: "Cancelled", COD 0 (+ follow-up moves to Courier Return)', async () => {
        const p = await makeParcel('unpaid return', { followUp: true });
        const base = (await state(p)).stock;
        await step(p, '"Cancelled" cod 0', deliveryStatus(p.shipment, 'Cancelled', { cod: 0 }), {
            shipStatus: 'Cancelled', orderStatus: 'Cancelled', paid: 0, due: 0, payStatus: 'Unpaid',
            restored: true, stock: base + 1, charge: SHIP_FEE, 'settlement.outcome': 'UNPAID_RETURN',
            followUp: (f) => f?.bucket === 'CANCELLED' && f?.type === 'Courier Return',
        });
        await step(p, 'duplicate "cancelled" (Steadfast retry)', deliveryStatus(p.shipment, 'cancelled', { cod: 0 }), {
            stock: base + 1, orderStatus: 'Cancelled',
        });
    });

    await scenario('6. cancelled_approval_pending → cancelled (one restock only)', async () => {
        const p = await makeParcel('cancel approval');
        const base = (await state(p)).stock;
        await step(p, 'cancelled_approval_pending', deliveryStatus(p.shipment, 'cancelled_approval_pending', { cod: 0 }), {
            shipStatus: 'Cancelled', orderStatus: 'Cancelled', stock: base + 1,
        });
        await step(p, 'cancelled', deliveryStatus(p.shipment, 'cancelled', { cod: 0 }), {
            stock: base + 1, 'settlement.outcome': 'UNPAID_RETURN',
        });
    });

    // ---------------------------------------------------------------- hold
    await scenario('7. Hold, released, then delivered', async () => {
        const p = await makeParcel('hold');
        await step(p, 'hold', deliveryStatus(p.shipment, 'hold', { cod: p.grand }), {
            shipStatus: 'Hold', orderStatus: 'Hold',
        });
        await step(p, 'pending (hold released, back on the way)', deliveryStatus(p.shipment, 'pending', { cod: p.grand }), {
            courierStatus: 'pending', orderStatus: (s) => s === 'Shipped' || s === 'InCourier',
        });
        await step(p, 'delivered', deliveryStatus(p.shipment, 'delivered', { cod: p.grand }), {
            shipStatus: 'Delivered', orderStatus: 'Delivered', payStatus: 'Paid',
        });
    });

    await scenario('8. "unknown" status must not move the order', async () => {
        const p = await makeParcel('unknown');
        await step(p, 'unknown', deliveryStatus(p.shipment, 'unknown', { cod: p.grand }), {
            courierStatus: 'unknown', orderStatus: 'InCourier', shipStatus: (s) => s === 'InReview' || s === 'Pending',
        });
        await step(p, 'unknown_approval_pending', deliveryStatus(p.shipment, 'unknown_approval_pending', { cod: p.grand }), {
            orderStatus: 'InCourier',
        });
    });

    // ---------------------------------------------------------------- matching / formats
    await scenario('9. Match by invoice only, amounts as strings', async () => {
        const p = await makeParcel('invoice only');
        await step(p, 'Delivered, no consignment_id, cod "1060"-style string',
            { ...deliveryStatus(p.shipment, 'Delivered', { byInvoiceOnly: true }), cod_amount: String(p.grand), delivery_charge: '60.00' }, {
                shipStatus: 'Delivered', paid: p.grand, charge: SHIP_FEE,
            });
    });

    await scenario('10. Admin entered the settlement by hand → courier must not overwrite it', async () => {
        const p = await makeParcel('manual');
        await send(deliveryStatus(p.shipment, 'partial_delivered', { cod: 500 }));
        const s = await prisma.shipment.findUnique({ where: { id: p.shipment.id } });
        await prisma.shipment.update({
            where: { id: s.id },
            data: { metadata: { ...s.metadata, settlement: { ...s.metadata.settlement, outcome: 'PARTIAL', collectedAmount: 700, source: 'manual' } } },
        });
        await step(p, 'partial_delivered again with cod 500', deliveryStatus(p.shipment, 'partial_delivered', { cod: 500 }), {
            'settlement.source': 'manual', 'settlement.collectedAmount': 700,
        });
    });

    await scenario('11. Edge requests', async () => {
        const r1 = await send(deliveryStatus({ consignmentId: '1', invoiceNumber: `${TAG}-NOPE` }, 'delivered', { cod: 1 }));
        check('unknown parcel → 200 (acknowledged, nothing changed)', r1.status, 200);
        const r2 = await send({ notification_type: 'tracking_update', consignment_id: 1, invoice: `${TAG}-NOPE`, tracking_message: 'x', updated_at: stamp() });
        check('tracking_update for unknown parcel → 200', r2.status, 200);
        const r3 = await send({ consignment_id: 1, invoice: `${TAG}-NOPE` });
        check('payload with no status → 400', r3.status, 400);
        const r4 = await send(deliveryStatus({ consignmentId: '1', invoiceNumber: `${TAG}-NOPE` }, 'delivered', { cod: 1 }));
        check('response has status "success" (Steadfast format)', r4.body?.status, 'success');
        if (TOKEN) {
            const r5 = await send(deliveryStatus({ consignmentId: '1', invoiceNumber: `${TAG}-NOPE` }, 'delivered', { cod: 1 }), { token: 'wrong-token' });
            check('wrong Bearer token → 401', r5.status, 401);
        }
    });
}

async function cleanup() {
    console.log('\nCleaning up test data...');
    try {
        if (created.orders.length) {
            // put back stock the test took that a return did not already put back
            for (const id of created.orders) {
                const s = await prisma.shipment.findUnique({ where: { orderId: id } });
                if (!s?.isStockRestored) {
                    await prisma.product.update({ where: { id: product.id }, data: { quantity: { increment: created.stockTaken.get(id) || 0 } } });
                }
            }
            await prisma.accountTransaction.deleteMany({ where: { orderId: { in: created.orders } } }).catch(() => {});
            await prisma.shipment.deleteMany({ where: { orderId: { in: created.orders } } });
            await prisma.orderItem.deleteMany({ where: { onlineOrderId: { in: created.orders } } });
            await prisma.onlineOrder.deleteMany({ where: { id: { in: created.orders } } });
            // after the orders are gone, so a follow-up sync running meanwhile cannot leave tasks behind
            await prisma.followUpTask.deleteMany({ where: { OR: [{ orderId: { in: created.orders } }, { customerName: 'Webhook Test' }] } });
        }
        if (created.customerId) await prisma.customer.delete({ where: { id: created.customerId } }).catch(() => {});
        if (product) {
            const after = await prisma.product.findUnique({ where: { id: product.id }, select: { quantity: true } });
            check('stock back to where it started', after.quantity, product.quantity);
        }
    } catch (e) {
        console.log(`\x1b[31mCleanup problem: ${e.message}. Delete orders starting with ${TAG} by hand.\x1b[0m`);
    }
}

main()
    .catch((e) => { fail++; failures.push(`setup: ${e.message}`); console.error(e); })
    .finally(async () => {
        await cleanup();
        console.log(`\n${pass} passed, ${fail} failed`);
        if (failures.length) console.log(failures.map((f) => `  - ${f}`).join('\n'));
        await prisma.$disconnect();
        process.exit(fail ? 1 : 0);
    });
