import Order from "../models/Order.js";
import Product from "../models/Product.js";
import { sendWhatsApp, messages } from "../services/whatsappService.js";
import { awardPoints } from "./loyaltyController.js";
import {
  whatsappQueue,
  emailQueue,
  addToQueue,
} from "../queues/index.js";
import { emailTemplates } from "../services/emailService.js";
import logger from "../utils/logger.js";
import { DELIVERY_FEE } from "../config/shipping.js";
import { checkVoucher, VoucherError } from "../services/vouchers.js";
import { confirmOrderPayment } from "../services/orderPayment.js";
import { getMonnifyConfig } from "../services/monnify.js";
import { sendServerError } from "../utils/httpErrors.js";
import { cancelOrder, markRefunded, OrderCancelError } from "../services/orderCancel.js";
import { advanceOrderStatus, OrderStatusError } from "../services/orderStatus.js";
import { naira } from "../utils/activityText.js";
import { pickVariant, VariantError } from "../services/variants.js";
import User from "../models/User.js";
import { checkRedeem, pointsValue, spendPoints, returnPoints, PointsError } from "../services/loyaltyPoints.js";

const shortOrderId = (order) => String(order._id).slice(-8).toUpperCase();

// @desc   Create new order
// @route  POST /api/orders
export const createOrder = async (req, res) => {
  try {
    // deliveryPrice from the client is deliberately ignored — the server sets
    // the fee, otherwise a tampered request could skip it entirely.
    const { orderItems, deliveryAddress, voucherCode, pointsToRedeem } = req.body;
    const deliveryPrice = DELIVERY_FEE;

    // Recalculate prices from database
    let itemsPrice = 0;

    const validatedItems = [];

    const productIds = orderItems.map((i) => i.product);

    const products = await Product.find({
      _id: { $in: productIds },
    });

    // quick lookup map
    const productMap = new Map();
    products.forEach((p) => productMap.set(p._id.toString(), p));

    // ── STOCK CHECK
    const stockErrors = [];

    // The same product (and colour) twice counts as one, against one shelf.
    const wanted = new Map();
    for (const item of orderItems) {
      const product = productMap.get(item.product.toString());

      if (!product) {
        stockErrors.push(`Product not found: ${item.product}`);
        continue;
      }

      if (!item.quantity || item.quantity < 1) {
        stockErrors.push(`Invalid quantity for ${product.name}`);
        continue;
      }

      // Products with colours need one; the price and photo can be the colour's.
      let picked;
      try {
        picked = pickVariant(product, item.variant);
      } catch (error) {
        if (error instanceof VariantError) { stockErrors.push(error.message); continue; }
        throw error;
      }
      item._picked = picked;
      const key = `${product._id}:${picked.variant?._id || ""}`;
      wanted.set(key, { product, picked, quantity: (wanted.get(key)?.quantity || 0) + item.quantity });
    }

    for (const { product, picked, quantity } of wanted.values()) {
      // A missing stock value means nobody has counted it: treat it as 0.
      // (Don't rely on Mongoose filling in the schema default — lean queries
      // and older documents don't have it.)
      const onShelf = picked.variant ? picked.variant.stock : product.stock;
      const available = Number(onShelf) > 0 ? Number(onShelf) : 0;
      const label = picked.variant ? `"${product.name}" in ${picked.variant.name}` : `"${product.name}"`;
      if (available < quantity) {
        stockErrors.push(
          available === 0
            ? `${label} is out of stock`
            : `${label} only has ${available} left in stock`,
        );
      }
    }

    if (stockErrors.length > 0) {
      return res.status(400).json({
        message: stockErrors.join(", "),
      });
    }

    // ── BUILD VALIDATED ITEMS
    for (const item of orderItems) {
      const product = productMap.get(item.product.toString());
      const { variant, price, image } = item._picked;

      itemsPrice += price * item.quantity;

      validatedItems.push({
        product: product._id,
        ...(variant ? { variant: variant._id, variantName: variant.name } : {}),
        name: product.name,
        image,
        price,
        quantity: item.quantity,
      });
    }

    // ── VOUCHER (re-checked here on the server; the checkout preview is only
    // a preview). The discount comes off the items, never delivery.
    let voucher;
    let discount = 0;
    if (voucherCode) {
      try {
        const result = await checkVoucher({ code: voucherCode, userId: req.user._id, itemsPrice });
        discount = result.discount;
        voucher = { code: result.voucher.code, discount };
      } catch (error) {
        if (error instanceof VoucherError) {
          return res.status(400).json({ message: error.message });
        }
        throw error;
      }
    }

    // ── LOYALTY POINTS: checked against the balance and capped at what the
    // items still cost after the voucher (delivery is always paid).
    let pointsRedeemed = 0;
    if (pointsToRedeem) {
      const me = await User.findById(req.user._id).select("loyaltyPoints").lean();
      try {
        pointsRedeemed = checkRedeem(pointsToRedeem, me?.loyaltyPoints || 0, itemsPrice - discount);
      } catch (error) {
        if (error instanceof PointsError) return res.status(400).json({ message: error.message });
        throw error;
      }
    }
    const pointsDiscount = pointsValue(pointsRedeemed);

    const totalPrice = itemsPrice - discount - pointsDiscount + deliveryPrice;

    // ── CREATE ORDER
    const order = await Order.create({
      user: req.user._id,

      orderItems: validatedItems,

      deliveryAddress,

      itemsPrice,

      voucher,

      discount,

      pointsRedeemed,

      pointsDiscount,

      deliveryPrice,

      totalPrice,

      status: "pending",

      isPaid: false,
    });

    // Points are taken now, so the customer can't pay a discounted price for
    // points they've since spent elsewhere. Someone spent them a moment ago:
    // undo the order. They come back if the order is cancelled, including
    // the automatic 48-hour cancel of unpaid orders.
    if (pointsRedeemed) {
      const left = await spendPoints(req.user._id, pointsRedeemed, `Spent on order #${order._id.toString().slice(-8).toUpperCase()}`);
      if (left === null) {
        await Order.deleteOne({ _id: order._id });
        return res.status(400).json({ message: "Your points balance has changed. Please check it and try again." });
      }
    }

    // Stock is only checked here, not decremented — it's committed once
    // payment is confirmed (see services/orderPayment.js), so unpaid orders
    // never hold inventory.

    // Notify the customer — email always fires (every account has one);
    // WhatsApp only fires when a delivery phone was actually given.
    const phone = order.deliveryAddress?.phone;
    const name = order.deliveryAddress?.fullName || "Customer";
    const orderId = order._id.toString().slice(-8).toUpperCase();

    if (phone) {
      await addToQueue(whatsappQueue, "order-confirmed", {
        phone,
        message: messages.orderConfirmed(name, orderId, order.totalPrice),
        type: "order-confirmed",
      });
    }

    const template = emailTemplates.orderConfirmed(
      name,
      orderId,
      order.totalPrice,
      order.orderItems,
    );

    await addToQueue(emailQueue, "order-confirmed", {
      to: req.user.email,
      subject: template.subject,
      html: template.html,
      type: "order-confirmed",
    });

    logger.info({ orderId: order._id }, "Order created");

    res.status(201).json(order);
  } catch (error) {
    return sendServerError(res, error, "createOrder error");
  }
};

// @desc   Start a Monnify payment for an order
// @route  POST /api/orders/:id/pay/init
// Generates the payment reference and saves it on the order *before* the
// customer pays, then returns everything the Monnify web SDK needs. The amount
// is the server's order total — never a client-side figure.
export const initPayment = async (req, res) => {
  try {
    const monnify = getMonnifyConfig();
    if (!monnify.isConfigured) {
      logger.error("Monnify is not configured (MONNIFY_* env vars missing)");
      return res.status(500).json({
        message: "Payments are temporarily unavailable. Please try again later.",
      });
    }

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ message: "Not authorized" });
    }
    if (order.isPaid) {
      return res.status(400).json({ message: "Order already paid" });
    }
    if (order.status !== "pending") {
      return res
        .status(400)
        .json({ message: "Order cannot be paid in current state" });
    }

    // A fresh reference per attempt (Monnify rejects reused references), tied
    // to this order so a webhook for it can only ever settle this order.
    order.paymentReference = `GF-${order._id}-${Date.now()}`;
    await order.save();

    res.json({
      reference: order.paymentReference,
      amount: order.totalPrice,
      currency: "NGN",
      customerName: order.deliveryAddress?.fullName || req.user.name,
      customerEmail: req.user.email,
      apiKey: monnify.apiKey,
      contractCode: monnify.contractCode,
      isTestMode: monnify.isTestMode,
    });
  } catch (error) {
    return sendServerError(res, error, "initPayment error");
  }
};

// @desc   Verify a Monnify payment with Monnify & mark the order as paid
// @route  PUT /api/orders/:id/pay
export const verifyPayment = async (req, res) => {
  const { reference } = req.body;

  try {
    if (!getMonnifyConfig().isConfigured) {
      return res.status(500).json({
        message: "Payments are temporarily unavailable. Please try again later.",
      });
    }

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ message: "Not authorized" });
    }
    if (order.isPaid) {
      return res.status(400).json({ message: "Order already paid" });
    }
    if (order.status !== "pending") {
      return res
        .status(400)
        .json({ message: "Order cannot be paid in current state" });
    }

    // The client may echo back the reference it paid with; it must be the
    // one we issued for this order.
    if (reference && reference !== order.paymentReference) {
      return res
        .status(400)
        .json({ message: "Payment reference does not match this order" });
    }

    const result = await confirmOrderPayment(order, {
      expectedEmail: req.user.email,
    });
    if (!result.ok) {
      return res.status(result.status).json({ message: result.message });
    }

    logger.info({ orderId: result.order._id }, "Order marked as paid");
    res.json(result.order);
  } catch (error) {
    return sendServerError(res, error, "verifyPayment error");
  }
};

// @desc   Get logged in user orders
// @route  GET /api/orders/myorders
export const getMyOrders = async (req, res) => {
  try {
    const orders = await Order.find({
      user: req.user._id,
    }).sort({ createdAt: -1 });

    res.json(orders);
  } catch (error) {
    return sendServerError(res, error, "getMyOrders error");
  }
};

// @desc   Get order by ID
// @route  GET /api/orders/:id
export const getOrderById = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).populate(
      "user",
      "name email",
    );

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    // Ensure owner
    if (order.user._id.toString() !== req.user._id.toString()) {
      return res.status(401).json({
        message: "Not authorized",
      });
    }

    res.json(order);
  } catch (error) {
    return sendServerError(res, error, "getOrderById error");
  }
};

// @desc   Cancel an order that hasn't shipped (admin). If it was paid: stock
//         back, voucher use freed, points reversed, refund recorded as due.
// @route  PUT /api/admin/orders/:id/cancel
export const cancelOrderHandler = async (req, res) => {
  try {
    const order = await cancelOrder(req.params.id, { reason: req.body.reason, actor: req.user });
    res.locals.activity = {
      summary: `Cancelled order #${shortOrderId(order)}${req.body.reason ? ` (${req.body.reason})` : ""}${order.refund?.status === "pending" ? `; refund of ${naira(order.refund.amount)} due` : ""}`,
      changes: { status: { to: "cancelled" }, reason: req.body.reason },
    };
    res.json(order);
  } catch (error) {
    if (error instanceof OrderCancelError) {
      return res.status(400).json({ message: error.message });
    }
    logger.error({ err: error }, "cancelOrder error");
    res.status(500).json({ message: "Couldn't cancel the order. Please try again." });
  }
};

// @desc   Record that the refund for a cancelled order was sent (admin)
// @route  PUT /api/admin/orders/:id/refund
export const markRefundedHandler = async (req, res) => {
  try {
    const order = await markRefunded(req.params.id, req.body);
    res.locals.activity = {
      summary: `Refund recorded for order #${shortOrderId(order)}: ${naira(order.refund?.amount)}${order.refund?.reference ? `, ref ${order.refund.reference}` : ""}`,
      changes: { refund: { status: order.refund?.status, amount: order.refund?.amount, reference: order.refund?.reference } },
    };
    res.json(order);
  } catch (error) {
    if (error instanceof OrderCancelError) {
      return res.status(400).json({ message: error.message });
    }
    logger.error({ err: error }, "markRefunded error");
    res.status(500).json({ message: "Couldn't record the refund. Please try again." });
  }
};

// @desc   Update order status (admin only)
// @route  PUT /api/orders/:id/status
export const updateOrderStatus = async (req, res) => {
  const { status, note } = req.body;

  // Cancelling has side effects (stock, voucher, points, refund, customer
  // messages), so it always goes through the cancellation service.
  if (status === "cancelled") {
    return cancelOrderHandler({ ...req, body: { reason: note || "Cancelled by admin" } }, res);
  }

  // "Paid" is set only by confirmOrderPayment after Monnify confirms the money
  // (that's also where stock is committed and points awarded). Setting it by
  // hand would skip all of that.
  if (status === "paid") {
    return res.status(400).json({ message: "Orders are marked paid automatically when Monnify confirms the payment." });
  }

  try {
    const order = await advanceOrderStatus(req.params.id, status, note);
    const from = order.statusHistory?.at(-2)?.status;
    res.locals.activity = {
      summary: `Order #${shortOrderId(order)}: ${from || "?"} → ${status}${note ? ` (${note})` : ""}`,
      changes: { status: { from: from ?? null, to: status } },
    };
    res.json(order.depopulate("user"));
  } catch (error) {
    if (error instanceof OrderStatusError) {
      return res.status(error.status).json({ message: error.message });
    }
    return sendServerError(res, error, "updateOrderStatus error");
  }
};

// The statuses the bulk action may set. Cancelling needs a reason and may
// refund, so it stays one order at a time.
export const BULK_STATUSES = ["processing", "shipped", "delivered"];

// @desc   Move several orders to the same status (admin)
// @route  PUT /api/admin/orders/status   { ids, status, note? }
// One order failing (e.g. still unpaid) doesn't stop the others.
export const bulkUpdateOrderStatus = async (req, res) => {
  const { ids, status, note } = req.body;
  const updated = [];
  const failed = [];
  for (const id of [...new Set(ids)]) {
    try {
      await advanceOrderStatus(id, status, note);
      updated.push(id);
    } catch (error) {
      if (!(error instanceof OrderStatusError)) logger.error({ err: error, id }, "bulk status error");
      failed.push({ id, message: error instanceof OrderStatusError ? error.message : "Couldn't update this order" });
    }
  }
  res.locals.activity = {
    summary: `${updated.length} order(s) → ${status}${failed.length ? ` (${failed.length} couldn't be moved)` : ""}`,
    changes: { status: { to: status }, orders: updated, failed: failed.map((x) => x.id) },
  };
  res.json({ updated, failed });
};
