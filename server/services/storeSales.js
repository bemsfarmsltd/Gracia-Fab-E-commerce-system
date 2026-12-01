import Product from "../models/Product.js";
import StoreSale, { saleNumber } from "../models/StoreSale.js";
import { nextNumber } from "../models/Counter.js";
import { changeStock } from "./stock.js";
import StockMovement from "../models/StockMovement.js";
import { STORE_PAYMENT_METHOD_IDS } from "../config/storeSales.js";
import logger from "../utils/logger.js";
import User from "../models/User.js";
import Order from "../models/Order.js";
import { awardPoints } from "../controllers/loyaltyController.js";
import { pickVariant, VariantError } from "./variants.js";
import { purchasePoints, takeBackPoints, checkRedeem, pointsValue, spendPoints, returnPoints, PointsError } from "./loyaltyPoints.js";
import crypto from "node:crypto";
import { sendEmail, emailTemplates } from "./emailService.js";
import { siteUrl } from "../utils/siteUrl.js";
import { normalizeNgPhone, displayNgPhone, placeholderEmail, isPlaceholderEmail, shownEmail, phoneSearchDigits } from "../utils/customerContact.js";

export class SaleError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const naira = (n) => `₦${Math.round(n).toLocaleString("en-NG")}`;

// Rings up a sale. Prices come from the products (never from the till), and
// stock comes off the shared count at once. If any item has run out (e.g. it
// just sold online) nothing is sold and nothing is taken.
export async function createSale(input, actor) {
  const { paymentMethod, amountTendered, paymentReference, customerName, customerPhone, note } = input;
  const discount = Math.round(Number(input.discount) || 0);

  if (!STORE_PAYMENT_METHOD_IDS.includes(paymentMethod)) throw new SaleError("Choose how the customer paid");
  if (discount > 0 && !actor.isAdmin) throw new SaleError("Only the owner can give a discount", 403);
  if (discount > 0 && !input.discountReason) throw new SaleError("Say why you're giving a discount");

  // The same product (and colour) scanned twice becomes one line.
  const qtyById = new Map();
  for (const { productId, variantId, quantity } of input.items) {
    const key = `${productId}:${variantId || ""}`;
    const prev = qtyById.get(key);
    qtyById.set(key, { productId, variantId, quantity: (prev?.quantity || 0) + quantity });
  }
  const products = await Product.find({ _id: { $in: [...new Set(input.items.map((i) => i.productId))] } }).select("name price stock image variants").lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  // Loyalty: only a customer account (not the owner or staff) earns points.
  let customer = null;
  if (input.customerId) {
    customer = await User.findOne({ _id: input.customerId, isAdmin: { $ne: true }, role: { $ne: "staff" } }).select("name loyaltyPoints").lean();
    if (!customer) throw new SaleError("That customer account wasn't found. Search for them again.");
  }

  const missing = [...qtyById.values()].map((l) => l.productId).filter((id) => !byId.has(id));
  if (missing.length) throw new SaleError("A product in this sale no longer exists. Remove it and try again.", 400, { missing });

  // Products with colours need one; the price can be the colour's.
  const lines = [...qtyById.values()].map(({ productId, variantId, quantity }) => {
    const p = byId.get(productId);
    let picked;
    try {
      picked = pickVariant(p, variantId);
    } catch (err) {
      if (err instanceof VariantError) throw new SaleError(err.message);
      throw err;
    }
    const { variant, price } = picked;
    return {
      product: p._id,
      ...(variant ? { variant: variant._id, variantName: variant.name } : {}),
      name: p.name,
      unitPrice: price,
      quantity,
      lineTotal: price * quantity,
      _available: Number(variant ? variant.stock : p.stock) || 0,
    };
  });
  const label = (l) => (l.variantName ? `"${l.name}" in ${l.variantName}` : `"${l.name}"`);
  const short = lines.filter((l) => l._available < l.quantity);
  if (short.length) {
    throw new SaleError(
      short.map((l) => `Only ${l._available} of ${label(l)} left`).join("; "),
      400,
      { short: short.map((l) => ({ product: l.product, variant: l.variant, name: l.name, available: l._available })) },
    );
  }
  for (const l of lines) delete l._available;

  const subtotal = lines.reduce((t, l) => t + l.lineTotal, 0);
  if (discount > subtotal) throw new SaleError("The discount is more than the sale");

  // Loyalty points the customer spends: their own, in blocks of 100, worth
  // no more than what's left after any discount.
  let pointsRedeemed = 0;
  if (input.pointsToRedeem) {
    if (!customer) throw new SaleError("Pick the customer's account to use their points");
    try {
      pointsRedeemed = checkRedeem(input.pointsToRedeem, customer.loyaltyPoints || 0, subtotal - discount);
    } catch (err) {
      if (err instanceof PointsError) throw new SaleError(err.message);
      throw err;
    }
  }
  const pointsDiscount = pointsValue(pointsRedeemed);
  const total = subtotal - discount - pointsDiscount;

  let tendered;
  let change;
  if (paymentMethod === "cash") {
    tendered = Math.round(Number(amountTendered ?? total));
    if (tendered < total) throw new SaleError(`The customer handed over ${naira(tendered)}, but the total is ${naira(total)}`);
    change = tendered - total;
  }

  const number = await nextNumber("storeSale");
  const sale = await StoreSale.create({
    number,
    items: lines,
    subtotal,
    discount,
    discountReason: discount > 0 ? input.discountReason : undefined,
    total,
    paymentMethod,
    amountTendered: tendered,
    change,
    paymentReference: paymentReference || undefined,
    customerName: customerName || customer?.name || undefined,
    customerPhone: customerPhone || undefined,
    customer: customer?._id,
    pointsRedeemed,
    pointsDiscount,
    note: note || undefined,
    soldBy: actor._id,
    soldByName: actor.name,
    status: "processing",
  });

  // Take the stock. Someone may have bought the last one online a moment ago:
  // then put back what this sale took and stop.
  const taken = [];
  for (const line of lines) {
    const result = await changeStock({
      productId: line.product, variantId: line.variant, change: -line.quantity, reason: "store_sale", sale: sale._id, actor, note: saleNumber(number), unitPrice: line.unitPrice,
    });
    if (!result) {
      for (const t of taken) {
        await changeStock({ productId: t.product, variantId: t.variant, change: t.quantity, reason: "store_void", sale: sale._id, actor, note: `${saleNumber(number)} not completed: not enough stock`, unitPrice: t.unitPrice });
      }
      await StoreSale.deleteOne({ _id: sale._id });
      const now = await Product.findById(line.product).select("stock variants").lean();
      const left = line.variant ? (now?.variants || []).find((v) => String(v._id) === String(line.variant))?.stock : now?.stock;
      throw new SaleError(`Only ${Number(left) || 0} of ${line.variantName ? `"${line.name}" in ${line.variantName}` : `"${line.name}"`} left. It may have just sold online.`, 409);
    }
    taken.push(line);
  }

  // Take the points (only if the balance still covers them: two tills, or
  // an online order, could spend them at the same moment). If not, undo.
  if (pointsRedeemed) {
    const left = await spendPoints(customer._id, pointsRedeemed, `Spent on shop purchase ${saleNumber(number)}`);
    if (left === null) {
      for (const t of taken) {
        await changeStock({ productId: t.product, variantId: t.variant, change: t.quantity, reason: "store_void", sale: sale._id, actor, note: `${saleNumber(number)} not completed: points balance changed`, unitPrice: t.unitPrice });
      }
      await StoreSale.deleteOne({ _id: sale._id });
      throw new SaleError("The customer's points balance has just changed. Search for them again and retry.", 409);
    }
  }

  sale.status = "completed";
  await sale.save();

  // Points go on straight away (no background job), so the receipt can show
  // them. A points hiccup never undoes a sale that's already been paid for.
  let customerPoints;
  if (customer) {
    const points = purchasePoints(total);
    try {
      customerPoints = await awardPoints(customer._id, points, `Shop purchase ${saleNumber(number)}`);
      sale.pointsAwarded = points;
      await sale.save();
    } catch (err) {
      logger.error({ err, sale: sale._id }, "Couldn't award loyalty points for a shop sale");
    }
  }
  return Object.assign(sale, { customerPoints });
}

// Registered customers for the till's loyalty search: by name, email, or a
// phone number they've given on an online order. Staff, owners and blank
// searches are left out.
export async function findTillCustomers(q) {
  const term = String(q || "").trim();
  if (term.length < 2) return [];
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const digits = term.replace(/\D/g, "");
  const or = [{ name: { $regex: escaped, $options: "i" } }, { email: { $regex: escaped, $options: "i" } }];
  const phoneByUser = new Map();
  if (digits.length >= 4) {
    // Last digits, so 0803..., +234 803... and 803... all match.
    const tail = digits.slice(-10);
    const orders = await Order.find({ "deliveryAddress.phone": { $exists: true } })
      .select("user deliveryAddress.phone createdAt")
      .sort({ createdAt: -1 })
      .limit(5000)
      .lean();
    for (const o of orders) {
      const p = String(o.deliveryAddress?.phone || "").replace(/\D/g, "");
      if (p && p.endsWith(tail) && o.user && !phoneByUser.has(String(o.user))) phoneByUser.set(String(o.user), o.deliveryAddress.phone);
    }
    if (phoneByUser.size) or.push({ _id: { $in: [...phoneByUser.keys()] } });
  }
  // The phone saved on the account (customers signed up at the till), whole or partial.
  const phoneDigits = phoneSearchDigits(term);
  if (phoneDigits) or.push({ phone: { $regex: phoneDigits } });
  const users = await User.find({ isAdmin: { $ne: true }, role: { $ne: "staff" }, $or: or })
    .select("name email phone loyaltyPoints loyaltyTier")
    .sort({ name: 1 })
    .limit(8)
    .lean();
  return users.map((u) => tillCustomerView(u, phoneByUser.get(String(u._id))));
}

// A customer as the till shows them: no stand-in email, phone readable.
function tillCustomerView(u, orderPhone = null) {
  return {
    _id: u._id,
    name: u.name,
    email: shownEmail(u.email),
    phone: displayNgPhone(u.phone) || orderPhone || null,
    points: u.loyaltyPoints || 0,
    tier: u.loyaltyTier || "bronze",
  };
}

const WELCOME_DAYS = 7;
const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

// Emails a walk-in customer a link to choose a password (shop page
// /set-password, same endpoint as staff invites), so they can sign in
// online and see their points.
async function sendWelcome(user) {
  const token = crypto.randomBytes(32).toString("hex");
  user.inviteTokenHash = hashToken(token);
  user.inviteExpiresAt = new Date(Date.now() + WELCOME_DAYS * 24 * 60 * 60 * 1000);
  await user.save();
  const t = emailTemplates.customerWelcome(user.name, `${siteUrl()}/set-password?token=${token}`);
  await sendEmail({ to: user.email, subject: t.subject, html: t.html });
}

// Quick sign-up at the till for a walk-in customer, so the sale can earn
// points. Name and Nigerian mobile number are required; email is optional.
// Someone who already has an account (same phone or email) is returned as
// they are, so staff just pick them; giving an email for a phone-only
// account adds it. Returns { customer, status: "created" | "existing" |
// "email-added", welcomeSent }.
export async function signUpTillCustomer({ name, phone, email }, actor) {
  const number = normalizeNgPhone(phone);
  if (!number) throw new SaleError("Enter a Nigerian mobile number, like 0803 111 2233");
  const address = email ? String(email).trim().toLowerCase() : null;

  const [byPhone, byEmail] = await Promise.all([
    User.findOne({ phone: number }),
    address ? User.findOne({ email: address }) : null,
  ]);
  for (const u of [byPhone, byEmail]) {
    if (u && (u.isAdmin || u.role === "staff")) throw new SaleError("That phone or email belongs to a staff account. Use a customer's own details.");
  }
  if (byPhone && byEmail && String(byPhone._id) !== String(byEmail._id)) {
    throw new SaleError("That phone and that email belong to two different accounts. Search for the customer instead.", 409);
  }

  const existing = byPhone || byEmail;
  if (existing) {
    let status = "existing";
    let welcomeSent = false;
    if (!existing.phone) existing.phone = number;
    if (address && isPlaceholderEmail(existing.email)) {
      existing.email = address;
      status = "email-added";
    }
    await existing.save();
    // A real email that hasn't chosen a password from the till yet: a fresh link.
    if (address && existing.signedUpVia === "till" && (status === "email-added" || existing.inviteTokenHash)) {
      await sendWelcome(existing).then(() => { welcomeSent = true; }).catch((err) => logger.error({ err }, "Till welcome email failed"));
    }
    return { customer: tillCustomerView(existing), status, welcomeSent };
  }

  let user;
  try {
    user = await User.create({
      name: String(name).trim(),
      email: address || placeholderEmail(number),
      phone: number,
      // Unusable until they choose one from the welcome email.
      password: crypto.randomBytes(32).toString("hex"),
      signedUpVia: "till",
      signedUpBy: actor._id,
    });
  } catch (err) {
    // Signed up a moment ago on another till: use that account.
    if (err?.code === 11000) {
      const again = await User.findOne(address ? { $or: [{ phone: number }, { email: address }] } : { phone: number });
      if (again) return { customer: tillCustomerView(again), status: "existing", welcomeSent: false };
    }
    throw err;
  }
  let welcomeSent = false;
  if (address) {
    await sendWelcome(user).then(() => { welcomeSent = true; }).catch((err) => logger.error({ err }, "Till welcome email failed"));
  }
  return { customer: tillCustomerView(user), status: "created", welcomeSent };
}

// Owner only: undo a completed sale and put the stock back.
export async function voidSale(id, { reason }, actor) {
  const sale = await StoreSale.findOneAndUpdate(
    { _id: id, status: "completed" },
    { $set: { status: "voided", voidedAt: new Date(), voidedBy: actor._id, voidedByName: actor.name, voidReason: reason } },
    { new: true },
  );
  if (!sale) {
    const exists = await StoreSale.exists({ _id: id });
    throw new SaleError(exists ? "This sale was already voided" : "Sale not found", exists ? 400 : 404);
  }
  for (const line of sale.items) {
    // Same cost and price as the sale itself, so the profit report nets to 0.
    const original = await StockMovement.findOne({ sale: sale._id, product: line.product, ...(line.variant ? { variant: line.variant } : {}), reason: "store_sale" }).select("+unitCost").lean();
    let back = null;
    try {
      back = await changeStock({ productId: line.product, variantId: line.variant || undefined, change: line.quantity, reason: "store_void", sale: sale._id, actor, note: `${saleNumber(sale.number)} voided: ${reason}`, unitPrice: line.unitPrice, unitCost: original?.unitCost });
    } catch (err) {
      logger.warn({ err, sale: sale._id, product: line.product }, "Couldn't return stock for a voided sale (colour removed?)");
    }
    if (!back) logger.error({ sale: sale._id, product: line.product }, "Couldn't return stock for a voided sale (product deleted?)");
  }
  if (sale.customer && sale.pointsAwarded > 0) {
    await takeBackPoints(sale.customer, sale.pointsAwarded, `Shop purchase ${saleNumber(sale.number)} voided`);
  }
  if (sale.customer && sale.pointsRedeemed > 0) {
    await returnPoints(sale.customer, sale.pointsRedeemed, `Shop purchase ${saleNumber(sale.number)} voided: points returned`);
  }
  return sale;
}

// Totals for cash-up and reports: completed sales only.
export async function salesSummary(filter) {
  const rows = await StoreSale.aggregate([
    { $match: { ...filter, status: "completed" } },
    { $group: { _id: "$paymentMethod", sales: { $sum: 1 }, total: { $sum: "$total" }, units: { $sum: { $sum: "$items.quantity" } } } },
    { $sort: { _id: 1 } },
  ]);
  const byMethod = rows.map((r) => ({ method: r._id, sales: r.sales, total: r.total, units: r.units }));
  return {
    byMethod,
    sales: byMethod.reduce((t, r) => t + r.sales, 0),
    total: byMethod.reduce((t, r) => t + r.total, 0),
    units: byMethod.reduce((t, r) => t + r.units, 0),
  };
}
