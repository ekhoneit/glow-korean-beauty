// src/utils/db.js
const { PrismaClient } = require('@prisma/client');

// The database is remote (~200ms per round trip). Prisma's default 5s interactive
// transaction limit is too short for multi-step writes such as a courier return
// (order + stock + follow-up + shipment), so allow more time.
const base = new PrismaClient({ transactionOptions: { maxWait: 10000, timeout: 30000 } });

// Transient network blips to the remote DB pooler surface as P1001 ("can't reach
// database server") — the query never ran, so it is always safe to retry.
// P1017 ("server closed the connection") is only retried for reads, because a
// write may already have been applied before the connection dropped.
const READ_OPS = new Set([
    'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow',
    'findMany', 'count', 'aggregate', 'groupBy', 'queryRaw', '$queryRaw', '$queryRawUnsafe',
]);
const MAX_RETRIES = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const prisma = base.$extends({
    query: {
        async $allOperations({ operation, args, query }) {
            for (let attempt = 0; ; attempt++) {
                try {
                    return await query(args);
                } catch (err) {
                    const code = err && err.code;
                    const retryable = code === 'P1001' || (code === 'P1017' && READ_OPS.has(operation));
                    if (!retryable || attempt >= MAX_RETRIES) throw err;
                    await sleep(300 * (attempt + 1));
                }
            }
        },
    },
});

module.exports = prisma;
