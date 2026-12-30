const express = require("express");
const { authMiddleware } = require("../middlewares/authMiddleware");
const { requirePanelPermission } = require("../middlewares/permissionMiddleware");
const c = require("../controllers/integrationController");

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Settings -> Website Connect (admin)
const admin = express.Router();
const view = [authMiddleware, requirePanelPermission("integrations.view")];
const manage = [authMiddleware, requirePanelPermission("integrations.manage")];
admin.get("/", ...view, wrap(c.list));
admin.get("/:id/logs", ...view, wrap(c.logs));
admin.post("/", ...manage, wrap(c.create));
admin.put("/:id", ...manage, wrap(c.update));
admin.delete("/:id", ...manage, wrap(c.remove));
admin.post("/:id/regenerate", ...manage, wrap(c.regenerate));
admin.post("/:id/test", ...manage, wrap(c.test));
admin.post("/:id/sync-products", ...manage, wrap(c.syncProducts));
admin.post("/:id/sync-orders", ...manage, wrap(c.syncOrders));

// /api/v1: the client's own website (x-api-key)
const v1 = express.Router();
v1.post("/webhooks/woocommerce/:id", wrap(c.wooWebhook));
v1.get("/ping", wrap(c.apiKeyAuth), wrap(c.v1Ping));
v1.post("/register", wrap(c.apiKeyAuth), wrap(c.v1Register));
v1.get("/catalog", wrap(c.apiKeyAuth), wrap(c.v1Catalog));
v1.post("/orders", wrap(c.apiKeyAuth), wrap(c.v1CreateOrder));
v1.get("/orders/:externalId", wrap(c.apiKeyAuth), wrap(c.v1GetOrder));
v1.post("/products", wrap(c.apiKeyAuth), wrap(c.v1UpsertProducts));

module.exports = { admin, v1 };
