// Records who first confirmed an order (moved it out of Pending), for the Ads P&L "who confirmed" view.
const prisma = require("./db");

// statuses that mean the order was confirmed by the team (or got further)
const CONFIRMED_STATUSES = new Set(["Confirmed", "Processing", "ReadyToShip", "InCourier", "ShipLater", "Hold", "PreOrder", "Shipped", "Delivered", "Returned", "Missing", "Lost"]);

async function nameOf(req, fallback) {
    if (fallback) return fallback;
    const authId = req?.user?.id;
    if (!authId) return req?.user?.name || req?.user?.email || "Admin";
    const admin = await prisma.adminUser.findFirst({ where: { authId }, select: { name: true } });
    return admin?.name || req.user?.name || req.user?.email || "Admin";
}

/**
 * Fields to add to an order update when it is confirmed for the first time; {} otherwise.
 * existing: { status, confirmedAt }   via: "ONLINE_ORDERS" | "FOLLOW_UP"
 */
async function confirmStamp(req, existing, nextStatus, via, name) {
    if (!nextStatus || !existing || existing.confirmedAt) return {};
    if (!CONFIRMED_STATUSES.has(nextStatus) || CONFIRMED_STATUSES.has(existing.status)) return {};
    return {
        confirmedAt: new Date(),
        confirmedBy: await nameOf(req, name),
        confirmedByAuthId: req?.user?.id || null,
        confirmedVia: via,
    };
}

module.exports = { CONFIRMED_STATUSES, confirmStamp };
