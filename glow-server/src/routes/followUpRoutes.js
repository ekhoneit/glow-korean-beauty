const express = require("express");
const router = express.Router();
const { authMiddleware } = require("../middlewares/authMiddleware");
const { hasAnyPermission } = require("../middlewares/permissionMiddleware");
const {
  getFollowUps,
  syncFollowUps,
  claimFollowUpTask,
  logFollowUpCall,
  assignFollowUpAgent,
  convertFollowUpToOrder,
  cancelFollowUpOrder,
  markFollowUpFake,
  updateFollowUpStatus,
  getAgentPerformance,
  getPerformanceAgents,
  savePerformanceAgents,
  updateFollowUpCustomer,
} = require("../controllers/followUpController");
const { requirePanelPermission } = require("../middlewares/permissionMiddleware");

router.get("/", authMiddleware, getFollowUps);
router.get("/cycle", authMiddleware, require("../controllers/followUpController").getFollowUpCycle);
router.put("/cycle", authMiddleware, requirePanelPermission("all_orders.manage"), require("../controllers/followUpController").saveFollowUpCycle);
router.get("/performance", authMiddleware, getAgentPerformance);
router.get("/performance/agents", authMiddleware, getPerformanceAgents);
router.put("/performance/agents", authMiddleware, savePerformanceAgents);
router.post("/sync", authMiddleware, syncFollowUps);
// Order Distribution: the team to assign to, and assigning (checked inside: all_orders.assign)
router.get("/team", authMiddleware, require("../controllers/orderDistributionController").getTeam);
router.post("/assign", authMiddleware, require("../controllers/orderDistributionController").assignTasks);
router.post("/:id/claim", authMiddleware, claimFollowUpTask);
router.post("/:id/log", authMiddleware, logFollowUpCall);
router.patch("/:id/assign", authMiddleware, assignFollowUpAgent);
router.post("/:id/convert", authMiddleware, convertFollowUpToOrder);
router.post("/:id/cancel", authMiddleware, cancelFollowUpOrder);
router.post("/:id/move", authMiddleware, requirePanelPermission(["all_orders.log", "all_orders.manage", "all_orders.convert"]), require("../controllers/followUpController").moveFollowUpTask);
router.post("/:id/fake", authMiddleware, hasAnyPermission("all_orders.mark_fake"), markFollowUpFake);
router.patch("/:id/status", authMiddleware, updateFollowUpStatus);
// fix the customer's name / mobile / address from the Manage drawer
router.patch("/:id/customer", authMiddleware, requirePanelPermission(["all_orders.manage", "all_orders.log", "all_orders.convert", "order.update"]), updateFollowUpCustomer);

module.exports = router;
