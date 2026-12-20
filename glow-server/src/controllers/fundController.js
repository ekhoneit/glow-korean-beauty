// Investment & Withdrawal: money put into or taken out of the business account by hand.
//  - INVESTMENT  owner / partner capital. It sits in the account and pays for ads, stock,
//                salaries..., but it is never income or profit.
//  - WITHDRAWAL  anyone taking money out (owner, supply chain staff, petty cash...),
//                always with a name and a purpose.
// Entries are never edited or deleted; a wrong one is cancelled with a reason.
//
// The cash statement puts every money movement the software knows about in one place:
//   balance = investment + customer collections + employee sales + other income
//           − expenses − supplier payments − courier charges − refunds − withdrawals
// and "balance without investment" = balance − total investment, which is what the
// business itself has earned so far (negative = the capital is not back yet).
const prisma = require("../utils/db.js");
const { successResponse } = require("../utils/responseHandler");
const { actorOf } = require("../utils/stockContext");
const { helpers } = require("./inventoryController");

const { nextNo, range, round2, num, int, fail, handle, TX, docDate, bdStart } = helpers;

const TYPES = ["INVESTMENT", "WITHDRAWAL"];
const CATEGORIES = {
    OWNER_DRAWING: "Owner Drawing",
    SUPPLY_CHAIN: "Supply Chain / Product Purchase",
    PETTY_CASH: "Petty Cash / Office",
    STAFF_ADVANCE: "Staff Advance / Loan",
    OTHER: "Other",
};
const METHODS = ["Cash", "Bank", "bKash", "Nagad", "Rocket", "Card", "Other"];
const MAX_AMOUNT = 1000000000;

const shape = (e) => ({ ...e, amount: num(e.amount), categoryLabel: e.category ? CATEGORIES[e.category] || e.category : null });
const clean = (v, max) => {
    const s = String(v ?? "").trim().replace(/\s+/g, " ");
    return s ? s.slice(0, max) : null;
};

// GET /api/accounting/funds?type&start&end&search&status&category
const listFunds = async (req, res) => {
    try {
        const { where: date } = range(req.query);
        const type = TYPES.includes(req.query.type) ? req.query.type : null;
        const status = ["ACTIVE", "CANCELLED"].includes(req.query.status) ? req.query.status : null;
        const category = CATEGORIES[req.query.category] ? req.query.category : null;
        const search = String(req.query.search || "").trim();
        const where = {
            ...(date ? { date } : {}),
            ...(type ? { type } : {}),
            ...(status ? { status } : {}),
            ...(category ? { category } : {}),
            ...(search
                ? {
                      OR: ["entryNo", "personName", "employeeId", "purpose", "reference", "note"].map((f) => ({
                          [f]: { contains: search, mode: "insensitive" },
                      })),
                  }
                : {}),
        };
        const rows = (await prisma.fundEntry.findMany({ where, orderBy: [{ date: "desc" }, { id: "desc" }], take: 1000 })).map(shape);

        const active = rows.filter((r) => r.status === "ACTIVE");
        const sum = (list) => round2(list.reduce((t, r) => t + r.amount, 0));
        const byCategory = Object.keys(CATEGORIES).map((k) => ({
            category: k,
            label: CATEGORIES[k],
            amount: sum(active.filter((r) => r.type === "WITHDRAWAL" && r.category === k)),
        }));
        const people = new Map();
        for (const r of active) {
            const key = `${r.type}|${r.personName.toLowerCase()}|${r.employeeId || ""}`;
            const p = people.get(key) || { type: r.type, personName: r.personName, employeeId: r.employeeId, amount: 0, count: 0 };
            p.amount = round2(p.amount + r.amount);
            p.count += 1;
            people.set(key, p);
        }
        return successResponse(res, {
            success: true,
            data: rows,
            totals: {
                investment: sum(active.filter((r) => r.type === "INVESTMENT")),
                withdrawal: sum(active.filter((r) => r.type === "WITHDRAWAL")),
                entries: active.length,
                cancelled: rows.length - active.length,
                byCategory,
                byPerson: [...people.values()].sort((a, b) => b.amount - a.amount),
            },
            options: { categories: CATEGORIES, methods: METHODS },
        });
    } catch (err) {
        return handle(res, err, "list fund entries");
    }
};

/**
 * POST /api/accounting/funds
 * { type, amount, date?, personName, employeeId?, purpose?, category?, method?, reference?, note? }
 */
const createFund = async (req, res) => {
    try {
        const b = req.body || {};
        const type = String(b.type || "").toUpperCase();
        if (!TYPES.includes(type)) fail(400, "Type must be INVESTMENT or WITHDRAWAL");

        const amount = round2(Number(b.amount));
        if (!Number.isFinite(amount) || amount <= 0) fail(400, "Enter an amount above 0");
        if (amount > MAX_AMOUNT) fail(400, "Amount is too large");

        const personName = clean(b.personName, 100);
        if (!personName || personName.length < 2) fail(400, type === "INVESTMENT" ? "Investor name is required" : "Name is required");
        const employeeId = clean(b.employeeId, 50);
        const purpose = clean(b.purpose, 300);
        const category = type === "WITHDRAWAL" ? String(b.category || "OTHER").toUpperCase() : null;
        if (type === "WITHDRAWAL") {
            if (!CATEGORIES[category]) fail(400, "Pick what kind of withdrawal this is");
            if (!purpose || purpose.length < 3) fail(400, "Purpose of the withdrawal is required");
        }
        const method = METHODS.includes(b.method) ? b.method : "Cash";
        if (b.date && !bdStart(b.date)) fail(400, "Date must be YYYY-MM-DD");
        if (b.date && bdStart(b.date) > new Date()) fail(400, "Date can not be in the future");

        const entry = await prisma.$transaction(
            async (tx) =>
                tx.fundEntry.create({
                    data: {
                        entryNo: await nextNo(tx, type === "INVESTMENT" ? "INV" : "WDR"),
                        type,
                        category,
                        date: docDate(b.date),
                        amount,
                        personName,
                        employeeId,
                        purpose,
                        method,
                        reference: clean(b.reference, 120),
                        note: clean(b.note, 1000),
                        createdBy: actorOf(req),
                    },
                }),
            TX
        );
        return successResponse(res, `${entry.entryNo} saved`, shape(entry), 201);
    } catch (err) {
        return handle(res, err, "create fund entry");
    }
};

// POST /api/accounting/funds/:id/cancel { reason }
const cancelFund = async (req, res) => {
    try {
        const id = int(req.params.id);
        const reason = clean(req.body?.reason, 300);
        if (!reason || reason.length < 3) fail(400, "Write why this entry is cancelled");
        const entry = await prisma.fundEntry.findUnique({ where: { id } });
        if (!entry) fail(404, "Entry not found");
        const done = await prisma.fundEntry.updateMany({
            where: { id, status: "ACTIVE" },
            data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: actorOf(req), cancelReason: reason },
        });
        if (!done.count) fail(409, `${entry.entryNo} is already cancelled`);
        return successResponse(res, `${entry.entryNo} cancelled`, null);
    } catch (err) {
        return handle(res, err, "cancel fund entry");
    }
};

// ------------------------------------------------------------- cash statement
// Every money movement: where it comes from and which date it counts on.
// Customer money is counted on the order date, the same as the other accounting reports.
const FLOWS = [
    { key: "investment", dir: 1, model: "fundEntry", date: "date", amount: "amount", where: { type: "INVESTMENT", status: "ACTIVE" } },
    { key: "collections", dir: 1, model: "onlineOrder", date: "orderDate", amount: "paidAmount", where: { paidAmount: { gt: 0 } } },
    { key: "employeeSales", dir: 1, model: "employeeSale", date: "createdAt", amount: "totalAmount", where: { status: "COMPLETED" } },
    { key: "otherIncome", dir: 1, model: "accountTransaction", date: "date", amount: "amount", where: { type: "INCOME" } },
    { key: "expenses", dir: -1, model: "accountTransaction", date: "date", amount: "amount", where: { type: "EXPENSE" } },
    { key: "supplierPayments", dir: -1, model: "supplierPayment", date: "date", amount: "amount", where: {} },
    { key: "courierCharges", dir: -1, model: "shipment", date: "updatedAt", amount: "courierCharge", where: { courierCharge: { gt: 0 } } },
    { key: "refunds", dir: -1, model: "saleReturn", date: "createdAt", amount: "refundAmount", where: { status: { not: "Rejected" }, refundAmount: { gt: 0 } } },
    { key: "withdrawals", dir: -1, model: "fundEntry", date: "date", amount: "amount", where: { type: "WITHDRAWAL", status: "ACTIVE" } },
];
const FLOW_KEYS = FLOWS.map((f) => f.key);
const emptyFlows = () => Object.fromEntries(FLOW_KEYS.map((k) => [k, 0]));
const netOf = (f) => round2(FLOWS.reduce((t, x) => t + x.dir * (f[x.key] || 0), 0));
const bdMonth = (d) => new Date(new Date(d).getTime() + 6 * 3600 * 1000).toISOString().slice(0, 7);

async function totalsBefore(start) {
    const out = emptyFlows();
    if (!start) return out;
    const sums = await Promise.all(
        FLOWS.map((f) =>
            prisma[f.model].aggregate({ _sum: { [f.amount]: true }, where: { ...f.where, [f.date]: { lt: start } } })
        )
    );
    FLOWS.forEach((f, i) => (out[f.key] = round2(num(sums[i]._sum[f.amount]))));
    return out;
}

// GET /api/accounting/funds/statement?start&end
const getCashStatement = async (req, res) => {
    try {
        const { start, end, where } = range(req.query);
        if (start && end && start > end) fail(400, "Start date is after the end date");

        const [before, rowsPerFlow, withdrawalRows] = await Promise.all([
            totalsBefore(start),
            Promise.all(
                FLOWS.map((f) =>
                    prisma[f.model].findMany({
                        where: { ...f.where, ...(where ? { [f.date]: where } : {}) },
                        select: { [f.date]: true, [f.amount]: true },
                    })
                )
            ),
            prisma.fundEntry.findMany({
                where: { type: "WITHDRAWAL", status: "ACTIVE", ...(where ? { date: where } : {}) },
                select: { category: true, amount: true },
            }),
        ]);

        const period = emptyFlows();
        const months = new Map();
        FLOWS.forEach((f, i) => {
            for (const r of rowsPerFlow[i]) {
                const amt = num(r[f.amount]);
                if (!amt) continue;
                period[f.key] += amt;
                const m = bdMonth(r[f.date]);
                if (!months.has(m)) months.set(m, emptyFlows());
                months.get(m)[f.key] += amt;
            }
        });
        for (const k of FLOW_KEYS) period[k] = round2(period[k]);

        const opening = netOf(before);
        const closing = round2(opening + netOf(period));
        const investmentToDate = round2(before.investment + period.investment);
        const ownerDrawingsToDate = await prisma.fundEntry
            .aggregate({
                _sum: { amount: true },
                where: { type: "WITHDRAWAL", status: "ACTIVE", category: "OWNER_DRAWING", ...(end ? { date: { lte: end } } : {}) },
            })
            .then((a) => round2(num(a._sum.amount)));

        // month by month, each with its own opening and closing balance
        let running = opening;
        const monthly = [...months.keys()].sort().map((month) => {
            const f = months.get(month);
            for (const k of FLOW_KEYS) f[k] = round2(f[k]);
            const net = netOf(f);
            const row = { month, opening: running, ...f, net, closing: round2(running + net) };
            running = row.closing;
            return row;
        });

        const withdrawalsByCategory = Object.keys(CATEGORIES).map((k) => ({
            category: k,
            label: CATEGORIES[k],
            amount: round2(withdrawalRows.filter((r) => r.category === k).reduce((t, r) => t + num(r.amount), 0)),
        }));

        return successResponse(res, {
            success: true,
            data: {
                range: { start: req.query.start || null, end: req.query.end || null },
                opening,
                period,
                totalIn: round2(FLOWS.filter((f) => f.dir > 0).reduce((t, f) => t + period[f.key], 0)),
                totalOut: round2(FLOWS.filter((f) => f.dir < 0).reduce((t, f) => t + period[f.key], 0)),
                // money that came from the business itself in this period (investment left out)
                businessNet: round2(netOf(period) - period.investment),
                closing,
                investmentToDate,
                ownerDrawingsToDate,
                // what the account holds beyond the owners' capital: the business's own earnings
                balanceWithoutInvestment: round2(closing - investmentToDate),
                withdrawalsByCategory,
                monthly,
            },
        });
    } catch (err) {
        return handle(res, err, "cash statement");
    }
};

/** money in the business account at the end of a day (every flow up to then), for the accounting dashboard */
async function cashPosition(end) {
    const until = end ? new Date(new Date(end).getTime() + 1) : new Date();
    const f = await totalsBefore(until);
    const balance = netOf(f);
    return {
        asOf: end || null,
        balance,
        investmentToDate: round2(f.investment),
        withdrawalsToDate: round2(f.withdrawals),
        balanceWithoutInvestment: round2(balance - f.investment),
        inflow: round2(f.investment + f.collections + f.employeeSales + f.otherIncome),
        outflow: round2(f.expenses + f.supplierPayments + f.courierCharges + f.refunds + f.withdrawals),
        flows: f,
    };
}

module.exports = { listFunds, createFund, cancelFund, getCashStatement, cashPosition, CATEGORIES, METHODS };
