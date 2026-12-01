import Order from "../models/Order.js";
import { changeStock } from "./stock.js";
import StockMovement from "../models/StockMovement.js";
import User from "../models/User.js";
import Voucher from "../models/Voucher.js";
import { whatsappQueue, emailQueue, addToQueue } from "../queues/index.js";
import { emailTemplates } from "./emailService.js";
import { messages } from "./whatsappService.js";
import logger from "../utils/logger.js";
import { purchasePoints, takeBackPoints, returnPoints } from "./loyaltyPoints.js";

export class OrderCancelError extends Error {}

// Orders that haven't left the building yet. Once shipped, it's a return.
const CANCELLABLE = ["pending", "paid", "processing"];

const shortId = (order) => order._id.toString().slice(-8).toUpperCase();

// Same formula markOrderPaid uses to award points.
const pointsFor = (order) => purchasePoints(order.totalPrice);

// Puts stock back (recorded in the stock history against the order). Copes
// with older products that have no stock field at all.
async function returnStock(items, { order, actor }) {
  for (const { product, variant, quantity } of items) {
    if (!product || !(quantity > 0)) continue;
    // Same cost and price as the sale, so the profit report nets to 0.
    const original = await StockMovement.findOne({ order, product, ...(variant ? { variant } : {}), reason: "online_sale" }).select("+unitCost +unitPrice").lean();
    try {
      await changeStock({ productId: product, variantId: variant || undefined, change: quantity, reason: "online_cancel", order, actor, unitPrice: original?.unitPrice, unitCost: original?.unitCost });
    } catch (err) {
      // E.g. that colour was removed since: count it back by hand in Inventory.
      logger.warn({ err, order, product, variant }, "Couldn't put a cancelled item back in stock");
    }
  }
}

async function notifyCustomer(order, { email, whatsapp }) {
  const user = await User.findById(order.user).select("name email");
  const name = order.deliveryAddress?.fullName || user?.name || "Customer";
  const phone = order.deliveryAddress?.phone;
  const template = email(name);
  if (user?.email) {
    await addToQueue(emailQueue, template.type, { to: user.email, subject: template.subject, html: template.html, type: template.type });
  }
  if (phone) {
    await addToQueue(whatsappQueue, template.type, { phone, message: whatsapp(name), type: template.type });
  }
}

// Cancels an order that hasn't shipped. If it was paid:
//   - returns the stock payment took (stockCommitted; older orders without
//     it get all their items back, which is what was taken back then)
//   - frees its voucher use and takes back the loyalty points it earned
//   - records a refund of the order total as owed (sent in the Monnify
//     dashboard, then recorded with markRefunded)
// and tells the customer. The status change is a conditional update, so two
// simultaneous cancels can't return stock twice.
export async function cancelOrder(orderId, { reason, actor } = {}) {
  const current = await Order.findById(orderId);
  if (!current) throw new OrderCancelError("Order not found");
  if (current.status === "cancelled") throw new OrderCancelError("This order is already cancelled");
  if (!CANCELLABLE.includes(current.status)) {
    throw new OrderCancelError(
      `Order is already ${current.status} — it can't be cancelled now. Handle it as a return.`,
    );
  }

  const wasPaid = current.isPaid;
  const refund = wasPaid
    ? { status: "pending", amount: current.totalPrice }
    : { status: "none" };

  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: { $in: CANCELLABLE } },
    {
      $set: { status: "cancelled", cancelledAt: new Date(), cancelReason: reason, refund },
      $push: {
        statusHistory: {
          status: "cancelled",
          note: wasPaid
            ? `Cancelled: ${reason}. Refund of ₦${current.totalPrice.toLocaleString("en-NG")} due.`
            : `Cancelled: ${reason}.`,
        },
      },
    },
    { new: true },
  );
  if (!order) throw new OrderCancelError("This order was just changed by someone else — refresh and try again");

  if (wasPaid) {
    const taken = order.stockCommitted?.length
      ? order.stockCommitted
      : order.orderItems.map((i) => ({ product: i.product, variant: i.variant, quantity: i.quantity }));
    await returnStock(taken, { order: order._id, actor });

    if (order.voucher?.code) {
      await Voucher.updateOne({ code: order.voucher.code, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
    }

    await takeBackPoints(order.user, pointsFor(order), `Order #${shortId(order)} cancelled`);
  }
  // Points spent on the order come back, paid or not.
  if (order.pointsRedeemed > 0) {
    await returnPoints(order.user, order.pointsRedeemed, `Order #${shortId(order)} cancelled: points returned`);
  }

  const id = shortId(order);
  const refundAmount = wasPaid ? order.totalPrice : null;
  await notifyCustomer(order, {
    email: (name) => ({ ...emailTemplates.orderCancelled(name, id, refundAmount), type: "order-cancelled" }),
    whatsapp: (name) => messages.orderCancelled(name, id, refundAmount),
  });

  logger.info({ orderId: order._id, wasPaid, reason }, "Order cancelled");
  return order;
}

// Records that the refund for a cancelled, paid order has been sent (in the
// Monnify dashboard), and tells the customer.
export async function markRefunded(orderId, { reference, note }) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: "cancelled", "refund.status": "pending" },
    {
      $set: {
        "refund.status": "refunded",
        "refund.reference": reference,
        "refund.note": note,
        "refund.refundedAt": new Date(),
      },
      $push: { statusHistory: { status: "cancelled", note: `Refund sent (ref ${reference})` } },
    },
    { new: true },
  );
  if (!order) {
    const existing = await Order.findById(orderId);
    if (!existing) throw new OrderCancelError("Order not found");
    if (existing.refund?.status === "refunded") throw new OrderCancelError("This refund is already recorded");
    throw new OrderCancelError("There's no refund due on this order");
  }

  const id = shortId(order);
  await notifyCustomer(order, {
    email: (name) => ({ ...emailTemplates.refundSent(name, id, order.refund.amount), type: "refund-sent" }),
    whatsapp: (name) => messages.refundSent(name, id, order.refund.amount),
  });

  logger.info({ orderId: order._id, reference }, "Refund recorded");
  return order;
}
