// src/utils/defaultAccountHeads.js
// The standard income / expense heads every store starts with (salary, rent,
// ads, utilities ...). Used by prisma/seed.js, the "seed default heads" button
// and at server start-up, so older client databases get any missing head.
// Heads are matched by title; an existing head is never changed or removed.

const DEFAULT_ACCOUNT_HEADS = [
    // Incomes
    { code: 'AH-INC-001', title: 'Direct Product Sales', type: 'INCOME', description: 'Revenue from direct e-commerce product orders', isSystem: true },
    { code: 'AH-INC-002', title: 'Delivery / Shipping Charges Collected', type: 'INCOME', description: 'Delivery fees collected from customers', isSystem: true },
    { code: 'AH-INC-003', title: 'Other Income & Cashback', type: 'INCOME', description: 'Discounts received, cashbacks, or auxiliary receipts', isSystem: false },
    { code: 'AH-INC-004', title: 'Affiliate & Partner Commission', type: 'INCOME', description: 'Incomes from affiliates, ads or brand partnerships', isSystem: false },

    // Expenses
    { code: 'AH-EXP-001', title: 'Digital Marketing & Ads', type: 'EXPENSE', description: 'Facebook ads, Google ads, TikTok promos, influencer marketing', isSystem: true },
    { code: 'AH-EXP-002', title: 'Courier Delivery Charges', type: 'EXPENSE', description: 'Extra courier bills only. Order delivery and return charges are already counted automatically in Profit & Loss.', isSystem: true },
    { code: 'AH-EXP-003', title: 'Packaging & Supplies', type: 'EXPENSE', description: 'Boxes, flyers, bubble wrap, poly bags, tape, and labels', isSystem: true },
    { code: 'AH-EXP-004', title: 'Staff Salaries & Allowances', type: 'EXPENSE', description: 'Employee salaries, bonuses, and staff incentives', isSystem: false },
    { code: 'AH-EXP-005', title: 'Office Rent & Warehouse', type: 'EXPENSE', description: 'Monthly office and warehouse rental payments', isSystem: false },
    { code: 'AH-EXP-006', title: 'Utilities (Electricity, Internet)', type: 'EXPENSE', description: 'Electricity, internet, water, and gas bills', isSystem: false },
    { code: 'AH-EXP-007', title: 'Software, Domain & Hosting', type: 'EXPENSE', description: 'Cloud servers, domain renewals, SaaS subscriptions', isSystem: false },
    { code: 'AH-EXP-008', title: 'Returned / Damaged Goods Loss', type: 'EXPENSE', description: 'Damaged or lost parcels. Return courier charges are already counted automatically in Profit & Loss.', isSystem: true },
    { code: 'AH-EXP-009', title: 'Office Stationery & Refreshment', type: 'EXPENSE', description: 'Tea, snacks, cleaning, printing papers, and consumables', isSystem: false },
    { code: 'AH-EXP-010', title: 'Miscellaneous Expenses', type: 'EXPENSE', description: 'Uncategorized day-to-day general expenses', isSystem: false },
    { code: 'AH-EXP-011', title: 'Payment Gateway & bKash Fees', type: 'EXPENSE', description: 'bKash, Nagad, card gateway and courier COD charges', isSystem: false },
    { code: 'AH-EXP-012', title: 'Transport & Conveyance', type: 'EXPENSE', description: 'Local transport, fuel, product pickup', isSystem: false },
];

async function nextFreeCode(prisma, type) {
    const prefix = type === 'INCOME' ? 'AH-INC-' : 'AH-EXP-';
    const rows = await prisma.accountHead.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
    const max = rows.reduce((m, r) => Math.max(m, parseInt(r.code.slice(prefix.length), 10) || 0), 0);
    return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/** Creates the default heads that are missing. Returns how many were created. */
async function ensureAccountHeads(prisma) {
    let created = 0;
    for (const head of DEFAULT_ACCOUNT_HEADS) {
        const exists = await prisma.accountHead.findFirst({
            where: { title: { equals: head.title, mode: 'insensitive' } },
            select: { id: true },
        });
        if (exists) continue;
        const codeTaken = await prisma.accountHead.findUnique({ where: { code: head.code }, select: { id: true } });
        const code = codeTaken ? await nextFreeCode(prisma, head.type) : head.code;
        await prisma.accountHead.create({ data: { ...head, code } });
        created++;
    }
    return created;
}

module.exports = { DEFAULT_ACCOUNT_HEADS, ensureAccountHeads };
