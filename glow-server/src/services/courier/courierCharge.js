/**
 * What the courier charges us for a parcel, so delivery-charge profit can be counted:
 * the customer pays the store's delivery charge (e.g. ৳80 / ৳150), the courier bills its own
 * rate (e.g. ৳60 / ৳120 + COD %). The difference is the store's.
 *
 * Order of trust for shipment.courierCharge (source kept in metadata.chargeInfo):
 *   courier  — the courier reported it (webhook / status payload: delivery_charge, delivery_fee)
 *   booking  — returned when the parcel was booked (Pathao create-order delivery_fee)
 *   estimate — the rate card in Courier Setup (zone rate + COD %), until the real bill arrives
 *   manual   — an admin entered it in the settlement form
 */
const courierConfig = require('./courierConfig');

// Areas around Dhaka that couriers price as "sub-Dhaka"
const SUB_DHAKA = [
    'savar', 'ashulia', 'dhamrai', 'keraniganj', 'gazipur', 'tongi', 'kaliakair', 'kapasia', 'sreepur', 'kaliganj',
    'narayanganj', 'rupganj', 'sonargaon', 'araihazar', 'siddhirganj', 'fatullah', 'nawabganj', 'dohar',
];
const ZONES = { insideDhaka: 'Inside Dhaka', subDhaka: 'Dhaka Sub-area', outsideDhaka: 'Outside Dhaka' };

const toNum = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
};
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** insideDhaka | subDhaka | outsideDhaka from any address text */
function zoneOf(...parts) {
    const t = parts.filter(Boolean).join(' ').toLowerCase();
    if (SUB_DHAKA.some((w) => t.includes(w))) return 'subDhaka';
    if (/\bdhaka\b|ঢাকা/.test(t)) return 'insideDhaka';
    return 'outsideDhaka';
}

/** Rate card from Courier Setup, as numbers (null = not set) */
function rateCard(courier) {
    const v = courierConfig.get(String(courier || '').toLowerCase()) || {};
    return {
        insideDhaka: toNum(v.rateInsideDhaka),
        subDhaka: toNum(v.rateSubDhaka),
        outsideDhaka: toNum(v.rateOutsideDhaka),
        codPercent: toNum(v.codChargePercent) || 0,
    };
}

/** Estimated bill: zone rate + COD %; null when the rate card has no rate for the zone */
function estimateCharge(courier, { zone, codAmount = 0 }) {
    const card = rateCard(courier);
    const base = card[zone];
    if (base === null || base === undefined) return null;
    const codFee = round2((Math.max(0, Number(codAmount) || 0) * card.codPercent) / 100);
    return { amount: round2(base + codFee), base, codFee, codPercent: card.codPercent, zone };
}

/** A charge the courier sent back when the parcel was booked, if any */
function bookingCharge(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const d = { ...(r.consignment || {}), ...(r.data && typeof r.data === 'object' ? r.data : {}) };
    return toNum(d.delivery_fee ?? d.delivery_charge ?? d.total_fee);
}

/** Charge info to store on a new shipment: { courierCharge, chargeInfo } */
function chargeAtBooking(courier, { raw, zone, codAmount }) {
    const booked = bookingCharge(raw);
    const at = new Date().toISOString();
    if (booked !== null && booked >= 0) {
        return { courierCharge: round2(booked), chargeInfo: { source: 'booking', amount: round2(booked), zone, at } };
    }
    const est = estimateCharge(courier, { zone, codAmount });
    if (est) return { courierCharge: est.amount, chargeInfo: { source: 'estimate', ...est, at } };
    return { courierCharge: null, chargeInfo: { source: 'unknown', zone, at } };
}

module.exports = { ZONES, zoneOf, rateCard, estimateCharge, bookingCharge, chargeAtBooking };
