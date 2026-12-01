import mongoose from "mongoose";
import Product from "../models/Product.js";
import StockMovement from "../models/StockMovement.js";
import logger from "../utils/logger.js";

// The only way stock counts change. Every change updates the product's count
// atomically (it can never go below 0) and records a StockMovement with the
// balance after, so a product's history always adds up to its stock.
//
// Products with colours (product.variants): every change names the colour
// (variantId). The colour's count changes, and the product's stock is reset
// to the sum of its colours in the same update, so it can't drift. A change
// to a product with colours that doesn't say which colour is refused.

export class StockError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const who = (actor) => (actor ? { actor: actor._id, actorName: actor.name } : {});

// The first time a product gets a movement, record what it held before
// history began, so its movements add up from the start.
async function ensureOpening(product, balanceBefore, at) {
  const exists = await StockMovement.exists({ product: product._id });
  if (exists) return;
  await StockMovement.create({
    product: product._id,
    productName: product.name,
    change: balanceBefore,
    balanceAfter: balanceBefore,
    reason: "opening",
    createdAt: new Date(at.getTime() - 1),
  });
}

async function record(product, { change, reason, order, sale, purchase, note, actor, unitPrice, unitCost, variant }) {
  const now = new Date();
  try {
    await ensureOpening(product, product.stock - change, now);
    return await StockMovement.create({
      product: product._id,
      productName: product.name,
      ...(variant ? { variant: variant._id, variantName: variant.name, variantBalanceAfter: variant.stock } : {}),
      change,
      balanceAfter: product.stock,
      reason,
      order,
      sale,
      purchase,
      // Owner-only, for the profit report: cost and price at this moment.
      unitCost: unitCost ?? product.costPrice ?? undefined,
      unitPrice,
      note,
      ...who(actor),
      createdAt: now,
    });
  } catch (err) {
    // The count itself already changed; don't undo a sale over a log write.
    logger.error({ err, product: product._id, change, reason }, "Couldn't record a stock movement");
    return null;
  }
}

// For a product with colours: refuse a change that doesn't name one, or
// names one it doesn't have.
async function checkVariantTarget(productId, variantId) {
  const p = await Product.findById(productId).select("variants._id variants.name").lean();
  if (!p) return null;
  const has = (p.variants || []).length > 0;
  if (has && !variantId) throw new StockError("This product comes in colours: choose which colour");
  if (variantId && !(p.variants || []).some((v) => String(v._id) === String(variantId))) {
    throw new StockError("That colour isn't on this product any more");
  }
  return p;
}

const asId = (id) => new mongoose.Types.ObjectId(String(id));

// Pipeline that adds `change` to one colour and resets the product's stock
// to the sum of its colours.
const variantChangePipeline = (variantId, change) => [
  {
    $set: {
      variants: {
        $map: {
          input: "$variants",
          as: "v",
          in: {
            $cond: [
              { $eq: ["$$v._id", asId(variantId)] },
              { $mergeObjects: ["$$v", { stock: { $add: [{ $ifNull: ["$$v.stock", 0] }, change] } }] },
              "$$v",
            ],
          },
        },
      },
    },
  },
  { $set: { stock: { $sum: "$variants.stock" } } },
  { $set: { isInStock: { $gt: ["$stock", 0] } } },
];

// Add (change > 0) or take (change < 0) stock. Taking more than is there is
// refused (returns null), never taken below 0. variantId: the colour, for a
// product with colours.
export async function changeStock({ productId, variantId, change, reason, order, sale, purchase, note, actor, unitPrice, unitCost }) {
  if (!Number.isInteger(change) || change === 0) throw new StockError("Change must be a whole number, not 0");
  if (!(await checkVariantTarget(productId, variantId))) return null;
  if (variantId) {
    const filter = change < 0
      ? { _id: productId, variants: { $elemMatch: { _id: asId(variantId), stock: { $gte: -change } } } }
      : { _id: productId, "variants._id": asId(variantId) };
    const product = await Product.findOneAndUpdate(filter, variantChangePipeline(variantId, change), { new: true }).select("+costPrice");
    if (!product) return null;
    const variant = product.variants.id(variantId);
    const movement = await record(product, { change, reason, order, sale, purchase, note, actor, unitPrice, unitCost, variant });
    product.costPrice = undefined;
    return { product, variant, movement };
  }
  const filter = { _id: productId };
  if (change < 0) filter.stock = { $gte: -change };
  const newStock = { $add: [{ $ifNull: ["$stock", 0] }, change] };
  const product = await Product.findOneAndUpdate(
    filter,
    [{ $set: { stock: newStock, isInStock: { $gt: [newStock, 0] } } }],
    { new: true },
  ).select("+costPrice");
  if (!product) return null;
  const movement = await record(product, { change, reason, order, sale, purchase, note, actor, unitPrice, unitCost });
  // The cost stays inside the server: callers get the product without it.
  product.costPrice = undefined;
  return { product, movement };
}

// Set the count to what was counted. Retries if someone else changed the
// count at the same moment (e.g. an online sale during a stock take).
// variantId: the colour, for a product with colours.
export async function setStockCount({ productId, variantId, count, reason = "count", note, actor }) {
  if (!Number.isInteger(count) || count < 0) throw new StockError("Count must be a whole number, 0 or more");
  if (!(await checkVariantTarget(productId, variantId))) return null;
  if (variantId) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await Product.findById(productId).select("name stock variants").lean();
      const v = (current?.variants || []).find((x) => String(x._id) === String(variantId));
      if (!v) return null;
      const before = Number(v.stock) || 0;
      if (before === count) return { product: current, variant: v, movement: null, before, unchanged: true };
      const product = await Product.findOneAndUpdate(
        { _id: productId, variants: { $elemMatch: { _id: asId(variantId), stock: v.stock ?? 0 } } },
        variantChangePipeline(variantId, count - before),
        { new: true },
      );
      if (!product) continue; // changed underneath us: read again
      const variant = product.variants.id(variantId);
      const movement = await record(product, { change: count - before, reason, note, actor, variant });
      return { product, variant, movement, before };
    }
    throw new StockError("The stock count kept changing while saving. Please try again.", 409);
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await Product.findById(productId).select("name stock").lean();
    if (!current) return null;
    const before = Number(current.stock) || 0;
    if (before === count) return { product: current, movement: null, before, unchanged: true };
    const product = await Product.findOneAndUpdate(
      { _id: productId, stock: current.stock ?? null },
      { $set: { stock: count, isInStock: count > 0 } },
      { new: true },
    );
    if (!product) continue; // changed underneath us: read again
    const movement = await record(product, { change: count - before, reason, note, actor });
    return { product, movement, before };
  }
  throw new StockError("The stock count kept changing while saving. Please try again.", 409);
}

// A brand-new product's starting stock.
export async function recordInitialStock(product, actor) {
  await StockMovement.create({
    product: product._id,
    productName: product.name,
    change: Number(product.stock) || 0,
    balanceAfter: Number(product.stock) || 0,
    reason: "initial",
    ...who(actor),
  }).catch((err) => logger.error({ err, product: product._id }, "Couldn't record initial stock"));
}

// Do the product's movements add up to its count? (They always should; a
// mismatch means a change bypassed this service.)
export async function reconcile(productId) {
  const [product, sums] = await Promise.all([
    Product.findById(productId).select("stock").lean(),
    StockMovement.aggregate([
      { $match: { product: new mongoose.Types.ObjectId(String(productId)) } },
      { $group: { _id: null, total: { $sum: "$change" }, count: { $sum: 1 } } },
    ]),
  ]);
  if (!product) return null;
  const stock = Number(product.stock) || 0;
  const movements = sums[0]?.count || 0;
  const total = sums[0]?.total ?? 0;
  // No history yet: nothing to disagree with.
  return { stock, movementsTotal: movements ? total : stock, movements, matches: movements === 0 || total === stock };
}
