import Order from "../models/Order.js";
import { changeStock } from "./stock.js";
import Voucher from "../models/Voucher.js";
import { pointsQueue, addToQueue } from "../queues/index.js";
import { queryTransaction } from "./monnify.js";
import logger from "../utils/logger.js";
import { purchasePoints } from "./loyaltyPoints.js";

// Monnify statuses that mean the customer paid at least the full amount.
const PAID_STATUSES = new Set(["PAID", "OVERPAID"]);

// Asks Monnify whether the order's payment went through and, if so, marks the
// order paid. This is the single path for confirming a payment — the checkout
// verify endpoint and the webhook both call it — so neither ever trusts what
// the browser or the webhook payload claims.
//
// Returns { ok: true, order } or { ok: false, status, message }.
export async function confirmOrderPayment(order, { expectedEmail } = {}) {
  if (order.isPaid) {
    return { ok: false, status: 400, message: "Order already paid" };
  }
  if (!order.paymentReference) {
    return {
      ok: false,
      status: 400,
      message: "No payment has been started for this order",
    };
  }

  const txn = await queryTransaction(order.paymentReference);

  logger.info(
    { orderId: order._id, paymentStatus: txn.paymentStatus },
    "Monnify transaction status received",
  );

  if (!PAID_STATUSES.has(txn.paymentStatus)) {
    return {
      ok: false,
      status: 400,
      message: `Payment not successful (${txn.paymentStatus})`,
    };
  }

  const amountPaid = Number(txn.amountPaid);
  if (!(amountPaid >= order.totalPrice)) {
    return { ok: false, status: 400, message: "Payment amount mismatch" };
  }

  const payerEmail = txn.customer?.email;
  if (
    expectedEmail &&
    payerEmail &&
    payerEmail.toLowerCase() !== expectedEmail.toLowerCase()
  ) {
    return { ok: false, status: 400, message: "Payment email mismatch" };
  }

  const updated = await markOrderPaid(
    { _id: order._id },
    {
      reference: txn.paymentReference,
      transactionReference: txn.transactionReference,
      status: txn.paymentStatus,
      amount: amountPaid,
      channel: txn.paymentMethod,
      paidAt: txn.paidOn,
    },
  );

  // Lost a race with the other confirmation path — it's paid either way.
  if (!updated) {
    return { ok: false, status: 400, message: "Order already paid" };
  }
  return { ok: true, order: updated };
}

// Marks an unpaid order as paid, commits its stock and awards loyalty points,
// exactly once.
//
// Stock is reserved here — at payment — rather than at order creation, so
// abandoned or never-paid orders can't drain inventory. The paid flag is
// flipped with a conditional update ({ isPaid: false }), so if the checkout
// verify call and the webhook race on the same order, only one of them wins
// and stock/points are applied once.
//
// Returns the updated order, or null if the order was already paid (or
// doesn't match `filter`).
export async function markOrderPaid(filter, paymentResult) {
  const order = await Order.findOneAndUpdate(
    { ...filter, isPaid: false },
    {
      $set: {
        isPaid: true,
        paidAt: new Date(),
        status: "processing",
        paymentResult,
      },
    },
    { new: true },
  );

  if (!order) return null;

  const shortfalls = [];
  const committed = []; // what was actually taken, for cancellations

  for (const item of order.orderItems) {
    // Never takes stock below zero; recorded in the stock history as an
    // online sale against this order.
    const label = item.variantName ? `${item.name} in ${item.variantName}` : item.name;
    let taken = null;
    try {
      taken = await changeStock({
        productId: item.product,
        variantId: item.variant || undefined,
        change: -item.quantity,
        reason: "online_sale",
        unitPrice: item.price,
        order: order._id,
      });
    } catch (err) {
      // The colour was removed (or added) while they were paying.
      logger.warn({ err, orderId: order._id, product: item.product }, "Couldn't take stock for a paid item");
    }

    if (!taken) {
      // Someone else bought the last units while this customer was paying.
      // The money is already taken, so the order stays paid — record the
      // shortfall where the admin will see it instead of failing silently.
      shortfalls.push(`${label} (×${item.quantity})`);
      continue;
    }
    committed.push({ product: item.product, ...(item.variant ? { variant: item.variant } : {}), quantity: item.quantity });
  }

  order.stockCommitted = committed;
  if (shortfalls.length > 0) {
    order.statusHistory.push({
      status: order.status,
      note: `Paid but out of stock at payment time: ${shortfalls.join(", ")}. Restock or refund.`,
    });
  }
  await order.save();
  if (shortfalls.length > 0) {
    logger.warn(
      { orderId: order._id, shortfalls },
      "Order paid but stock was insufficient for some items",
    );
  }

  // A voucher counts as used once its order is paid (not when entered).
  if (order.voucher?.code) {
    await Voucher.updateOne({ code: order.voucher.code }, { $inc: { usedCount: 1 } });
  }

  // Loyalty points (₦1 spent = 0.01 points, minimum 1 point).
  await addToQueue(pointsQueue, "purchase-points", {
    userId: order.user.toString(),
    points: purchasePoints(order.totalPrice),
    reason: `Purchase #${order._id.toString().slice(-8).toUpperCase()}`,
  });

  return order;
}
