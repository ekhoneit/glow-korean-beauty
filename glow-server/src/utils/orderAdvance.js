// Advance payment: money a customer pays before delivery (bKash, Nagad, bank...).
// It is part of order.paidAmount, so the courier only collects dueAmount.

const ADVANCE_METHODS = ["bKash", "Nagad", "Rocket", "Bank", "Cash", "Card", "Other"];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** paid / due / status for an order whose advance becomes `nextAdvance`. */
function totalsWithAdvance(order, nextAdvance) {
    const grand = round2(order.grandTotal);
    // money that came from somewhere other than the advance (e.g. courier collection)
    const otherPaid = Math.max(0, round2(order.paidAmount) - round2(order.advanceAmount));
    const paid = round2(otherPaid + nextAdvance);
    const due = Math.max(0, round2(grand - paid));
    const unpaid = ["Unpaid", "COD"].includes(order.paymentStatus) ? order.paymentStatus : "Unpaid";
    return {
        paidAmount: paid,
        dueAmount: due,
        paymentStatus: paid <= 0 ? unpaid : due <= 0 ? "Paid" : "Partial",
        maxAdvance: Math.max(0, round2(grand - otherPaid)),
    };
}

/**
 * Read { advanceAmount, advanceMethod, advanceReference, fullPaid } from a request body.
 * Returns null when the body says nothing about the advance.
 */
function readAdvanceInput(body = {}) {
    const has = ["advanceAmount", "advanceMethod", "advanceReference", "fullPaid"].some((k) => body[k] !== undefined);
    if (!has) return null;
    const amount = round2(body.advanceAmount);
    if (!Number.isFinite(amount) || amount < 0) throw Object.assign(new Error("Advance amount cannot be negative"), { status: 400 });
    const method = body.advanceMethod ? String(body.advanceMethod).trim() : null;
    if (method && !ADVANCE_METHODS.includes(method)) {
        throw Object.assign(new Error(`Advance method must be one of: ${ADVANCE_METHODS.join(", ")}`), { status: 400 });
    }
    const reference = body.advanceReference ? String(body.advanceReference).trim().slice(0, 120) : null;
    return { amount, method, reference, fullPaid: body.fullPaid === true || body.fullPaid === "true" };
}

/**
 * Write the advance on an order (inside a transaction) and fix paid/due/status.
 * `order` needs grandTotal, paidAmount, advanceAmount, paymentStatus.
 * With fullPaid the advance becomes whatever is still owed.
 */
async function applyOrderAdvance(tx, order, input, by) {
    const base = totalsWithAdvance(order, 0);
    const amount = input.fullPaid ? base.maxAdvance : input.amount;
    if (amount > base.maxAdvance + 0.001) {
        throw Object.assign(new Error(`Advance (৳${amount}) is more than the order total still owed (৳${base.maxAdvance})`), { status: 400 });
    }
    const { maxAdvance, ...totals } = totalsWithAdvance(order, amount);
    return tx.onlineOrder.update({
        where: { id: order.id },
        data: {
            ...totals,
            advanceAmount: amount,
            advanceMethod: amount > 0 ? input.method || order.advanceMethod || "bKash" : null,
            advanceReference: amount > 0 ? input.reference : null,
            advanceAt: amount > 0 ? (round2(order.advanceAmount) === amount && order.advanceAt ? order.advanceAt : new Date()) : null,
            advanceBy: amount > 0 ? by || order.advanceBy || null : null,
        },
    });
}

module.exports = { ADVANCE_METHODS, round2, totalsWithAdvance, readAdvanceInput, applyOrderAdvance };
