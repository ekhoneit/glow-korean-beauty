// Installs the stock ledger trigger + opening balance now (the server also does this on start).
//   npx prisma db push   (creates the inventory tables)
//   node scripts/inventory-setup.js
require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const { ensureInventoryLedger } = require("../src/utils/inventorySetup");

(async () => {
  const prisma = new PrismaClient();
  try {
    console.log("[inventory-setup]", await ensureInventoryLedger(prisma));
  } catch (err) {
    console.error("[inventory-setup] failed:", err.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
