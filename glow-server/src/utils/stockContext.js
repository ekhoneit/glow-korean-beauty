// Tags the stock changes made in the current transaction, so the StockMovements
// trigger (scripts/inventory-setup.js) records what caused them.
// Must run INSIDE a transaction (interactive `tx`, or as an item of a batch $transaction).
//   await setStockContext(tx, { type: 'SALE', refType: 'order', refId: 12, refLabel: 'Order #1001', by: 'Nahid' })
const prisma = require("./db.js");

const clean = (ctx = {}) => {
    const out = {};
    for (const k of ["type", "refType", "refId", "refLabel", "note", "by"]) {
        if (ctx[k] !== undefined && ctx[k] !== null && ctx[k] !== "") out[k] = k === "refId" ? Number(ctx[k]) : String(ctx[k]).slice(0, 250);
    }
    return JSON.stringify(out);
};

/** Interactive transaction: await setStockContext(tx, ctx) */
const setStockContext = (tx, ctx) =>
    tx.$executeRawUnsafe(`SELECT set_config('inv.ctx', $1, true)`, clean(ctx));

/** Batch transaction: prisma.$transaction([stockContextOp(ctx), ...ops]) */
const stockContextOp = (ctx) =>
    prisma.$executeRawUnsafe(`SELECT set_config('inv.ctx', $1, true)`, clean(ctx));

/** Who did it, for the ledger "By" column */
const actorOf = (req) => req?.user?.name || req?.user?.email || (req?.user ? "Admin" : "Website");

module.exports = { setStockContext, stockContextOp, actorOf };
