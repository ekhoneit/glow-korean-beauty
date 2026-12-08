// Advance payment: money paid before delivery. The courier collects only what is left.
export const ADVANCE_METHODS = ["bKash", "Nagad", "Rocket", "Bank", "Cash", "Card", "Other"];

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const taka = (n) => `৳${round2(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export const emptyAdvance = (order) => ({
    amount: order?.advanceAmount ? String(round2(order.advanceAmount)) : "",
    method: order?.advanceMethod || "bKash",
    reference: order?.advanceReference || "",
});

/** Totals for an order total and an advance. `otherPaid` is money paid some other way. */
export function advanceSummary(total, advanceAmount, otherPaid = 0) {
    const grand = Math.max(0, round2(total));
    const maxAdvance = Math.max(0, round2(grand - otherPaid));
    const advance = Math.max(0, round2(advanceAmount));
    const due = Math.max(0, round2(grand - otherPaid - advance));
    return {
        total: grand,
        advance,
        maxAdvance,
        due,
        tooMuch: advance > maxAdvance + 0.001,
        fullPaid: grand > 0 && advance > 0 && due <= 0,
    };
}

/** Payment figures of an order as stored by the server. */
export function orderPaymentOf(order) {
    const grand = round2(order?.grandTotal);
    const paid = round2(order?.paidAmount);
    const advance = round2(order?.advanceAmount);
    const due = order?.dueAmount === null || order?.dueAmount === undefined ? Math.max(0, grand - paid) : round2(order.dueAmount);
    return { grand, paid, advance, due, fullPaid: grand > 0 && due <= 0 && paid > 0 };
}
