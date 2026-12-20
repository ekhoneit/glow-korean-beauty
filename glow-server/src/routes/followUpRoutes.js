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
} = require("../controllers/followUpController");

router.get("/", authMiddleware, getFollowUps);
router.get("/performance", authMiddleware, getAgentPerformance);
router.get("/performance/agents", authMiddleware, getPerformanceAgents);
router.put("/performance/agents", authMiddleware, savePerformanceAgents);
router.post("/sync", authMiddleware, syncFollowUps);
router.post("/:id/claim", authMiddleware, claimFollowUpTask);
router.post("/:id/log", authMiddleware, logFollowUpCall);
router.patch("/:id/assign", authMiddleware, assignFollowUpAgent);
router.post("/:id/convert", authMiddleware, convertFollowUpToOrder);
router.post("/:id/cancel", authMiddleware, cancelFollowUpOrder);
router.post("/:id/fake", authMiddleware, hasAnyPermission("follow_up.mark_fake"), markFollowUpFake);
router.patch("/:id/status", authMiddleware, updateFollowUpStatus);

module.exports = router;
