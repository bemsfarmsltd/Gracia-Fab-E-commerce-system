import User from "../models/User.js";

// Points for a purchase, online or in the shop: ₦1 = 0.01 points (₦1,000 =
// 10 points), at least 1 point for any paid purchase.
export const purchasePoints = (total) => {
  const amount = Number(total) || 0;
  return amount > 0 ? Math.max(1, Math.floor(amount * 0.01)) : 0;
};

// Takes back points a cancelled order or voided shop sale earned. The
// balance never goes below 0 (the customer may have spent them already).
export async function takeBackPoints(userId, points, reason) {
  if (!userId || !(points > 0)) return;
  await User.updateOne({ _id: userId }, [
    { $set: { loyaltyPoints: { $max: [0, { $subtract: [{ $ifNull: ["$loyaltyPoints", 0] }, points] }] } } },
  ]);
  await User.updateOne({ _id: userId }, { $push: { pointsHistory: { points: -points, reason, type: "reversal" } } });
}

// ── Spending points: 100 points = ₦500 off, in blocks of 100, never more
// than the items cost (delivery is always paid).
export const POINT_VALUE = 5; // ₦ per point
export const REDEEM_STEP = 100;
export const pointsValue = (points) => (Number(points) || 0) * POINT_VALUE;

// The most points that can be spent: whole blocks of 100, no more than the
// customer has, worth no more than `maxDiscount` naira.
export function maxRedeemable(balance, maxDiscount) {
  const byBalance = Math.floor((Number(balance) || 0) / REDEEM_STEP) * REDEEM_STEP;
  const byPrice = Math.floor((Number(maxDiscount) || 0) / POINT_VALUE / REDEEM_STEP) * REDEEM_STEP;
  return Math.max(0, Math.min(byBalance, byPrice));
}

// Checks a request to spend points. Returns the points to spend (0 if none
// asked) or throws with a message for the customer or staff.
export class PointsError extends Error {}
export function checkRedeem(requested, balance, maxDiscount) {
  const points = Math.floor(Number(requested) || 0);
  if (!points) return 0;
  if (points % REDEEM_STEP !== 0) throw new PointsError(`Points are spent in blocks of ${REDEEM_STEP}`);
  if (points > (Number(balance) || 0)) throw new PointsError(`Only ${Number(balance) || 0} points available`);
  if (points > maxRedeemable(balance, maxDiscount)) throw new PointsError("That's more points than this order can use");
  return points;
}

// Takes spent points off atomically: only if the balance still covers them
// (two orders at once can't both spend the same points). Returns the new
// balance, or null if there weren't enough.
export async function spendPoints(userId, points, reason) {
  if (!(points > 0)) return null;
  const user = await User.findOneAndUpdate(
    { _id: userId, loyaltyPoints: { $gte: points } },
    { $inc: { loyaltyPoints: -points }, $push: { pointsHistory: { points: -points, reason, type: "redeem" } } },
    { new: true },
  ).select("loyaltyPoints");
  return user ? user.loyaltyPoints : null;
}

// Gives spent points back when the order or sale they paid for is cancelled.
export async function returnPoints(userId, points, reason) {
  if (!userId || !(points > 0)) return;
  await User.updateOne({ _id: userId }, { $inc: { loyaltyPoints: points }, $push: { pointsHistory: { points, reason, type: "returned" } } });
}
