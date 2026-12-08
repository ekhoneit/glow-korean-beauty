/**
 * What the courier charges us for a parcel, so delivery-charge profit can be counted:
 * the customer pays the store's delivery charge (e.g. ৳80 / ৳150), the courier bills its own
 * rate. The difference is the store's.
 *
 * The charge only ever comes from the courier itself (source kept in metadata.chargeInfo):
 *   booking  — returned when the parcel was booked (Pathao create-order delivery_fee)
 *   courier  — reported later (Steadfast webhook delivery_charge); always replaces the rest
 *   manual   — typed by an admin in the settlement form, only while the courier has sent none
 *   pending  — nothing from the courier yet; the parcel is left out of the profit totals
 */

// Areas around Dhaka that couriers price as "sub-Dhaka" (used to group the report)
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

/** A charge the courier sent back when the parcel was booked, if any */
function bookingCharge(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const d = { ...(r.consignment || {}), ...(r.data && typeof r.data === 'object' ? r.data : {}) };
    return toNum(d.delivery_fee ?? d.delivery_charge ?? d.total_fee);
}

/** Charge info to store on a new shipment: { courierCharge, chargeInfo } */
function chargeAtBooking(raw, zone) {
    const booked = bookingCharge(raw);
    const at = new Date().toISOString();
    if (booked !== null && booked >= 0) {
        return { courierCharge: round2(booked), chargeInfo: { source: 'booking', amount: round2(booked), zone, at } };
    }
    return { courierCharge: null, chargeInfo: { source: 'pending', zone, at } };
}

module.exports = { ZONES, zoneOf, bookingCharge, chargeAtBooking };
