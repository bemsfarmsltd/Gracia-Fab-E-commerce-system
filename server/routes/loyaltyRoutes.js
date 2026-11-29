import express from "express";
import { getLoyaltyInfo } from "../controllers/loyaltyController.js";
import protect from "../middleware/authMiddleware.js";

// Points are spent at checkout (pointsToRedeem on POST /api/orders) and at
// the shop till, never on their own: the old POST /redeem took points
// without discounting any order, so it was removed (30 Nov).
const router = express.Router();
router.get("/", protect, getLoyaltyInfo);

export default router;
