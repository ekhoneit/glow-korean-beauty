// One shape of the Profit & Loss statement, used by the page, the print view, the PDF and the Excel / CSV export,
// so they always show the same lines in the same order.
//
//   Revenue from sales      delivered orders (+ delivery fees from paid returns)
// − Cost of sales           product cost + courier charges (delivered and returned parcels)
// = Gross profit
// + Other income            income vouchers by head
// − Operating expenses      expense vouchers by head (ad spend is posted daily, automatically)
// = Net profit
// Then two sections for information only (already inside the lines above, or not part of profit).

const num = (v) => {
    const x = Number(v);
    return Number.isFinite(x) ? x : 0;
};
const r2 = (v) => Math.round(num(v) * 100) / 100;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * rows: { label, note?, amount, kind }  kind = line | subtotal | total | grand | info
 * amount is signed: costs are negative (shown in brackets). info rows may carry text in `value`.
 */
export function buildPnlStatement(p = {}) {
    const rv = p.revenue || {};
    const sc = p.shippingCost || {};
    const cg = p.cogs || {};
    const gp = p.grossProfit || {};
    const ex = p.operatingExpenses || {};
    const ad = p.adSpend || {};
    const rl = p.returnsAndLosses || {};
    const od = p.orders || {};
    const co = p.collections || {};
    const np = p.netProfit || {};

    const sales = num(rv.totalSales);
    const built = num(rv.grossProductSales) - num(rv.discountsAndPromos) + num(rv.shippingIncome) - num(rv.partialDeliveryShortfall);
    const adjust = r2(sales - built);
    const returnFees = num(rv.returnDeliveryFees);
    const salesRevenue = sales + returnFees;

    const cogs = num(cg.costOfGoodsSold);
    const courierDelivered = num(sc.totalShippingCost);
    const courierReturned = num(sc.returnCourierCost);
    const costOfSales = cogs + courierDelivered + courierReturned;

    const sections = [];

    // 1. revenue
    const rev = [
        { label: "Product sales (delivered orders)", note: `${plural(num(sc.orderCount), "order")} · ${plural(num(cg.unitsSold), "unit")} kept by customers`, amount: num(rv.grossProductSales), kind: "line" },
        { label: "Less: discounts and promo codes", amount: -num(rv.discountsAndPromos), kind: "line" },
        { label: "Delivery charges paid by customers", amount: num(rv.shippingIncome), kind: "line" },
    ];
    if (num(rv.partialDeliveryShortfall) > 0) rev.push({ label: "Less: not collected on partial deliveries", note: `${plural(num(od.partial), "partial delivery", "partial deliveries")}`, amount: -num(rv.partialDeliveryShortfall), kind: "line" });
    if (Math.abs(adjust) >= 1) rev.push({ label: "Other order adjustments", note: "Order totals that differ from price − discount + delivery", amount: adjust, kind: "line" });
    rev.push({ label: "Sales (delivered orders)", amount: sales, kind: "subtotal" });
    if (returnFees > 0) rev.push({ label: "Delivery fees from paid returns", note: plural(num(rl.paidReturnCount), "parcel"), amount: returnFees, kind: "line" });
    rev.push({ label: "Revenue from sales", amount: salesRevenue, kind: "total" });
    sections.push({ title: "Revenue", rows: rev });

    // 2. cost of sales
    const cos = [
        {
            label: "Product cost (cost of goods sold)",
            note: `${plural(num(cg.unitsSold), "unit")} at landed cost price${num(cg.estimatedItems) ? ` · ${plural(num(cg.estimatedItems), "item")} without a cost price: 65% of the selling price used` : ""}`,
            amount: -cogs,
            kind: "line",
        },
        {
            label: "Courier charges, delivered parcels",
            note: `${plural(num(sc.actualChargeCount), "parcel")} billed by the courier${num(sc.estimatedChargeCount) ? ` · ${num(sc.estimatedChargeCount)} not billed yet: customer delivery charge used` : ""}`,
            amount: -courierDelivered,
            kind: "line",
        },
    ];
    if (courierReturned > 0 || num(rl.returnedParcels) > 0) {
        cos.push({
            label: "Courier charges, returned parcels",
            note: `${plural(num(rl.returnedParcels), "parcel")} (${num(rl.paidReturnCount)} paid, ${num(rl.unpaidReturnCount)} unpaid)${num(sc.returnChargeEstimated) ? ` · ${num(sc.returnChargeEstimated)} not billed yet: delivery charge used` : ""}`,
            amount: -courierReturned,
            kind: "line",
        });
    }
    cos.push({ label: "Total cost of sales", amount: -costOfSales, kind: "subtotal" });
    cos.push({ label: "Gross profit", note: `${num(gp.marginPercent)}% of revenue from sales`, amount: num(gp.amount), kind: "grand" });
    sections.push({ title: "Cost of sales", rows: cos });

    // 3. other income
    const inc = (rv.otherIncomeBreakdown || []).map((h) => ({ label: h.head, amount: num(h.amount), kind: "line" }));
    if (!inc.length && num(rv.otherIncome)) inc.push({ label: "Other income", amount: num(rv.otherIncome), kind: "line" });
    if (!inc.length) inc.push({ label: "No other income in this period", amount: 0, kind: "line", empty: true });
    inc.push({ label: "Total other income", amount: num(rv.otherIncome), kind: "subtotal" });
    sections.push({ title: "Other income", rows: inc });

    // 4. operating expenses
    const opx = (ex.breakdown || []).map((h) => ({
        label: h.head,
        note: h.auto ? "Posted daily by itself from the campaigns linked to products" : undefined,
        amount: -num(h.amount),
        kind: "line",
        auto: Boolean(h.auto),
    }));
    if (!opx.length) opx.push({ label: "No expense vouchers in this period", amount: 0, kind: "line", empty: true });
    opx.push({ label: "Total operating expenses", amount: -num(ex.accountHeadExpenses), kind: "subtotal" });
    sections.push({ title: "Operating expenses", rows: opx });

    const net = { label: num(np.amount) >= 0 ? "Net profit" : "Net loss", note: `Gross profit + other income − operating expenses · ${num(np.marginPercent)}% of total revenue`, amount: num(np.amount), kind: "net" };

    // information
    const info = [];
    const platforms = ad.platforms || [];
    if (platforms.length || num(ad.booked)) {
        info.push({
            title: "Ad spend detail (already inside operating expenses)",
            rows: [
                ...platforms.map((x) => ({ label: x.label || x.platform, note: `$${num(x.usd).toFixed(2)}`, amount: -num(x.bdt), kind: "info" })),
                { label: "Ad spend posted to accounts", amount: -num(ad.booked), kind: "subtotal" },
            ],
        });
    }
    info.push({
        title: "Orders, returns and money to come (not part of the profit above)",
        rows: [
            { label: "Delivered orders", value: `${num(od.delivered)}${num(od.partial) ? ` (${num(od.partial)} partial)` : ""}`, kind: "info" },
            { label: "Average delivered order", amount: num(od.averageOrderValue), kind: "info" },
            { label: "Returned parcels", value: `${num(od.returned)} · ${num(rl.returnRatio)}% of finished parcels`, kind: "info" },
            { label: "Lost / missing parcels", value: String(num(od.lost)), kind: "info" },
            { label: "Confirmed, not delivered yet", note: plural(num(od.open), "order"), amount: num(od.openValue), kind: "info" },
            { label: "With the courier, cash to come", note: plural(num(od.withCourier), "parcel"), amount: num(od.withCourierDue), kind: "info" },
            { label: "Pending / cancelled / fake orders", value: `${num(od.pending)} / ${num(od.cancelled)} / ${num(od.fake)}`, kind: "info" },
            { label: "Due from customers on delivered orders", amount: num(od.deliveredDue), kind: "info" },
            { label: "Advance taken on delivered orders", amount: num(od.advance ?? od.advanceOnDelivered), kind: "info" },
            { label: "Customer payments received", amount: num(co.payments), kind: "info" },
            ...(num(rl.directRefunds) ? [{ label: "Refunds recorded on sale returns", note: `${plural(num(rl.returnCount), "return")} · not deducted above`, amount: -num(rl.directRefunds), kind: "info" }] : []),
        ],
    });

    // a balance, not a cost: show a real minus sign instead of the (brackets) used for costs
    const signedTk = (n) => `${n < 0 ? "-" : ""}৳${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    // money sitting with the couriers at the moment the report is opened (not tied to the period)
    const cm = p.courierMoney;
    if (cm && Array.isArray(cm.couriers) && cm.couriers.length) {
        const when = cm.at ? new Date(cm.at).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
        info.push({
            title: `Money with couriers right now${when ? ` (${when})` : ""} (not part of the profit above)`,
            rows: [
                ...cm.couriers.map((c) => {
                    const has = c.balance !== null && c.balance !== undefined;
                    const how = !c.connected ? "not connected" : c.source === "courier" ? "live balance from courier" : "from your orders, not yet paid by courier";
                    const sign = has && num(c.balance) < 0 ? " · negative = you owe the courier" : "";
                    return has
                        ? { label: `Held by ${c.name}`, note: how + sign, amount: num(c.balance), value: signedTk(num(c.balance)), negative: num(c.balance) < 0, kind: "info" }
                        : { label: `Held by ${c.name}`, value: c.note || how, kind: "info" };
                }),
                { label: "Total held by couriers", amount: num(cm.held), value: signedTk(num(cm.held)), negative: num(cm.held) < 0, kind: "subtotal" },
            ],
        });
    }

    return { sections, net, info, totalRevenue: num(rv.totalRevenue), salesRevenue };
}

/** flat rows for Excel / CSV */
export function pnlExportRows(st) {
    const out = [];
    for (const s of st.sections) for (const r of s.rows) if (!r.empty) out.push({ section: s.title, line: r.label, note: r.note || "", amount: r.amount });
    out.push({ section: "Net result", line: st.net.label, note: st.net.note, amount: st.net.amount });
    for (const s of st.info) for (const r of s.rows) out.push({ section: s.title, line: r.label, note: [r.value, r.note].filter(Boolean).join(" · "), amount: r.amount ?? "" });
    return out;
}

/** YYYY-MM-DD → DD.MM.YYYY */
export const dayDisplay = (d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).split("-").reverse().join(".") : "");
