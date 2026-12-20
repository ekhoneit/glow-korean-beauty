// Where the store's money sits with the couriers, right now (not tied to a date range):
//  - held: what the courier has collected and not paid out yet.
//    Steadfast: its own live balance (/get_balance).
//    Pathao: no balance API, so it is added up from our parcels: delivered (or paid-return) parcels that Pathao
//    has not marked "Payment Invoice" yet, money collected minus Pathao's charge for each.
//  - on the way: parcels handed to a courier and not finished; their due is cash still to be collected.
const prisma = require('../../utils/db');
const courierConfig = require('./courierConfig');
const { getCourierService } = require('./index');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const ON_THE_WAY = ['InCourier', 'Shipped'];
const NAMES = { STEADFAST: 'Steadfast', PATHAO: 'Pathao' };
const LIVE = { STEADFAST: true, PATHAO: false };
const FINISHED = ['Delivered', 'PartialDelivered', 'Returned'];

// Pathao: collected but not paid out yet, from our own shipment records
async function pathaoUnpaid() {
    const rows = await prisma.shipment.findMany({
        where: { courier: 'PATHAO', status: { in: FINISHED } },
        select: { status: true, courierStatus: true, codAmount: true, courierCharge: true, metadata: true },
    });
    let amount = 0;
    let parcels = 0;
    for (const s of rows) {
        if (/invoice/i.test(String(s.courierStatus || ''))) continue; // Pathao has paid this one
        const st = s.metadata && typeof s.metadata === 'object' ? s.metadata.settlement : null;
        const collected = st && st.collectedAmount != null ? Number(st.collectedAmount) : (s.status === 'Returned' ? 0 : Number(s.codAmount));
        if (!(collected > 0)) continue;
        amount += collected - (Number(s.courierCharge) || 0);
        parcels += 1;
    }
    return { amount: r2(amount), parcels };
}

let cache = null;
let cachedAt = 0;
const TTL = 60 * 1000;

async function build() {
    const open = await prisma.onlineOrder.findMany({
        where: { status: { in: ON_THE_WAY } },
        select: { dueAmount: true, shipment: { select: { courier: true } } },
    });
    const onTheWay = {};
    for (const o of open) {
        const c = String(o.shipment?.courier || 'OTHER').toUpperCase();
        const t = onTheWay[c] || (onTheWay[c] = { parcels: 0, due: 0 });
        t.parcels += 1;
        t.due += Number(o.dueAmount) || 0;
    }

    const couriers = [];
    for (const key of Object.keys(NAMES)) {
        const connected = courierConfig.isConfigured(key.toLowerCase());
        const way = onTheWay[key] || { parcels: 0, due: 0 };
        if (!connected && !way.parcels) continue;
        const row = { courier: key, name: NAMES[key], connected, live: false, source: null, balance: null, note: null, onTheWayParcels: way.parcels, onTheWayDue: r2(way.due) };
        if (!connected) row.note = 'Not connected';
        else if (!LIVE[key]) {
            const u = await pathaoUnpaid();
            row.balance = u.amount;
            row.source = 'orders';
            row.unpaidParcels = u.parcels;
            row.note = `From your orders: ${u.parcels} delivered parcel(s) Pathao has not paid yet, after its charge. Pathao gives no balance API.`;
        } else {
            try {
                const b = await getCourierService(key).getBalance();
                row.live = true;
                row.source = 'courier';
                row.balance = r2(b.balance);
            } catch (e) {
                row.note = `Could not read the balance now (${e.message})`;
            }
        }
        couriers.push(row);
    }
    const other = onTheWay.OTHER;
    return {
        at: new Date().toISOString(),
        couriers,
        held: r2(couriers.reduce((t, c) => t + (c.balance || 0), 0)),
        heldComplete: couriers.every((c) => !c.connected || c.balance !== null),
        onTheWay: {
            parcels: open.length,
            due: r2(open.reduce((t, o) => t + (Number(o.dueAmount) || 0), 0)),
            ...(other ? { withoutCourier: { parcels: other.parcels, due: r2(other.due) } } : {}),
        },
    };
}

async function courierMoney({ refresh = false } = {}) {
    if (!refresh && cache && Date.now() - cachedAt < TTL) return cache;
    cache = await build();
    cachedAt = Date.now();
    return cache;
}

module.exports = { courierMoney };
