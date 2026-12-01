import Product from "../models/Product.js";
import StockTake from "../models/StockTake.js";
import { changeStock } from "./stock.js";
import { findByCode } from "./barcodes.js";
import mongoose from "mongoose";

// Products with colours are counted per colour: a line is (product, colour).
const asId = (id) => (id ? new mongoose.Types.ObjectId(String(id)) : null);
const lineMatch = (productId, variantId) => ({ product: asId(productId), variant: variantId ? asId(variantId) : null });
const sameLine = (l, productId, variantId) => String(l.product) === String(productId) && String(l.variant || "") === String(variantId || "");

export class StockTakeError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function startStockTake({ name, category }, actor) {
  const existing = await StockTake.findOne({ status: "open" }).select("name").lean();
  if (existing) throw new StockTakeError(`"${existing.name}" is still open. Finish or cancel it first.`, 409);
  try {
    return await StockTake.create({ name, category: category || undefined, startedBy: actor._id, startedByName: actor.name });
  } catch (err) {
    if (err?.code === 11000) throw new StockTakeError("Another stock take was just started.", 409);
    throw err;
  }
}

async function openTake(id) {
  const take = await StockTake.findById(id).select("status category").lean();
  if (!take) throw new StockTakeError("Stock take not found", 404);
  if (take.status !== "open") throw new StockTakeError("This stock take is finished.");
  return take;
}

// The product (and colour) being counted, and the system's count for it.
async function productFor(take, productId, variantId) {
  const product = await Product.findById(productId).select("name stock category variants").lean();
  if (!product) throw new StockTakeError("Product not found", 404);
  if (take.category && product.category !== take.category) {
    throw new StockTakeError(`"${product.name}" isn't in ${take.category}, which this count covers.`);
  }
  const variants = product.variants || [];
  if (variants.length && !variantId) throw new StockTakeError(`"${product.name}" comes in colours: count each colour (scan its own label).`);
  const variant = variantId ? variants.find((v) => String(v._id) === String(variantId)) : null;
  if (variantId && !variant) throw new StockTakeError(`That colour of "${product.name}" isn't on the product any more.`, 404);
  return { ...product, variant, system: Number(variant ? variant.stock : product.stock) || 0 };
}

const newLine = (product, counted, actor) => ({
  product: product._id,
  ...(product.variant ? { variant: product.variant._id, variantName: product.variant.name } : {}),
  name: product.name,
  counted,
  systemAtCount: product.system,
  lastCountedBy: actor.name,
});

// Adds `by` to a product's count (a scan adds 1). The first time a product is
// counted, its current system count is noted.
export async function addToCount(id, productId, by, actor, variantId) {
  const take = await openTake(id);
  const product = await productFor(take, productId, variantId);
  const match = lineMatch(product._id, product.variant?._id);
  const inc = await StockTake.findOneAndUpdate(
    { _id: id, status: "open", lines: { $elemMatch: match } },
    { $inc: { "lines.$.counted": by }, $set: { "lines.$.lastCountedBy": actor.name } },
    { new: true },
  );
  if (!inc) {
    const pushed = await StockTake.findOneAndUpdate(
      { _id: id, status: "open", lines: { $not: { $elemMatch: match } } },
      { $push: { lines: newLine(product, Math.max(0, by), actor) } },
      { new: true },
    );
    // Someone else added the line at the same moment: add to theirs.
    if (!pushed) return addToCount(id, productId, by, actor, variantId);
    return { take: pushed, product };
  }
  return { take: inc, product };
}

export async function scanIntoCount(id, code, actor) {
  const product = await findByCode(code);
  if (!product) throw new StockTakeError(`No product has the code "${String(code).trim()}".`, 404);
  if ((product.variants || []).length && !product.variant) {
    throw new StockTakeError(`"${product.name}" comes in colours: scan the colour's own label.`);
  }
  return addToCount(id, product._id, 1, actor, product.variant?._id);
}

// Sets a product's (or colour's) count to an exact number.
export async function setCount(id, productId, counted, actor, variantId) {
  const take = await openTake(id);
  const product = await productFor(take, productId, variantId);
  const match = lineMatch(product._id, product.variant?._id);
  const updated = await StockTake.findOneAndUpdate(
    { _id: id, status: "open", lines: { $elemMatch: match } },
    { $set: { "lines.$.counted": counted, "lines.$.lastCountedBy": actor.name } },
    { new: true },
  );
  if (updated) return { take: updated, product };
  const pushed = await StockTake.findOneAndUpdate(
    { _id: id, status: "open", lines: { $not: { $elemMatch: match } } },
    { $push: { lines: newLine(product, counted, actor) } },
    { new: true },
  );
  return pushed ? { take: pushed, product } : setCount(id, productId, counted, actor, variantId);
}

export async function removeLine(id, productId, variantId) {
  await openTake(id);
  return StockTake.findOneAndUpdate({ _id: id, status: "open" }, { $pull: { lines: lineMatch(productId, variantId) } }, { new: true });
}

export { sameLine };

// The differences the owner will approve, and which products nobody counted.
export async function preview(take) {
  const filter = take.category ? { category: take.category } : {};
  const products = await Product.find(filter).select("name stock category variants").sort({ name: 1 }).lean();
  const counted = new Set(take.lines.map((l) => `${l.product}:${l.variant || ""}`));
  const lines = take.lines.map((l) => ({
    product: l.product, variant: l.variant || null, variantName: l.variantName || null, name: l.name, counted: l.counted, systemAtCount: l.systemAtCount,
    difference: l.counted - l.systemAtCount, lastCountedBy: l.lastCountedBy,
  })).sort((a, b) => a.name.localeCompare(b.name) || String(a.variantName || "").localeCompare(String(b.variantName || "")));
  // Products with colours: each colour not counted is its own entry.
  const uncounted = products.flatMap((p) =>
    (p.variants || []).length
      ? p.variants.filter((v) => !counted.has(`${p._id}:${v._id}`)).map((v) => ({ product: p._id, variant: v._id, variantName: v.name, name: p.name, stock: Number(v.stock) || 0 }))
      : counted.has(`${p._id}:`) ? [] : [{ product: p._id, variant: null, name: p.name, stock: Number(p.stock) || 0 }],
  );
  return {
    lines,
    uncounted,
    totals: {
      counted: lines.length,
      missingUnits: lines.reduce((t, l) => t + (l.difference < 0 ? -l.difference : 0), 0),
      extraUnits: lines.reduce((t, l) => t + (l.difference > 0 ? l.difference : 0), 0),
      uncounted: uncounted.length,
      uncountedUnits: uncounted.reduce((t, p) => t + p.stock, 0),
    },
  };
}

// Owner: apply the differences as "count" movements. With zeroUncounted,
// products nobody counted are set to 0 (a full count: not found = not there).
export async function completeStockTake(id, { zeroUncounted = false }, actor) {
  const take = await StockTake.findOneAndUpdate({ _id: id, status: "open" }, { $set: { status: "completed" } }, { new: true });
  if (!take) {
    const exists = await StockTake.exists({ _id: id });
    throw new StockTakeError(exists ? "This stock take is already finished." : "Stock take not found", exists ? 400 : 404);
  }
  const note = `Stock take "${take.name}"`;
  const results = [];
  // The stock on the shelf now for a line (the colour's, if it has one).
  const shelfNow = async (productId, variantId) => {
    const p = await Product.findById(productId).select("stock variants").lean();
    if (!variantId) return Number(p?.stock) || 0;
    return Number((p?.variants || []).find((v) => String(v._id) === String(variantId))?.stock) || 0;
  };
  // A change that can't apply (colour removed since) is noted, not fatal.
  const safeChange = async (args) => {
    try {
      return await changeStock(args);
    } catch {
      return null;
    }
  };
  const ids = (l) => ({ product: l.product, ...(l.variant ? { variant: l.variant, variantName: l.variantName } : {}) });
  for (const l of take.lines) {
    const variantId = l.variant || undefined;
    const difference = l.counted - l.systemAtCount;
    if (difference === 0) {
      results.push({ ...ids(l), name: l.name, counted: l.counted, systemAtCount: l.systemAtCount, difference: 0, stockAfter: await shelfNow(l.product, variantId) });
      continue;
    }
    let applied = difference;
    let r = await safeChange({ productId: l.product, variantId, change: difference, reason: "count", note, actor });
    let extra;
    if (!r && difference < 0) {
      // More sold since counting than the shelf now holds: go to 0 at most.
      const now = await shelfNow(l.product, variantId);
      applied = -now;
      r = now > 0 ? await safeChange({ productId: l.product, variantId, change: -now, reason: "count", note, actor }) : { product: { stock: 0 }, variant: { stock: 0 } };
      extra = `Only ${now} left to remove (sales since counting)`;
    }
    if (!r) { applied = 0; extra = "Not applied: this colour is no longer on the product"; }
    results.push({ ...ids(l), name: l.name, counted: l.counted, systemAtCount: l.systemAtCount, difference: applied, stockAfter: (variantId ? r?.variant?.stock : r?.product?.stock) ?? null, note: extra });
  }
  if (zeroUncounted) {
    const { uncounted } = await preview(take);
    for (const u of uncounted) {
      if (u.stock <= 0) continue;
      const r = await safeChange({ productId: u.product, variantId: u.variant || undefined, change: -u.stock, reason: "count", note: `${note}: not found`, actor });
      results.push({ ...ids(u), name: u.name, counted: null, systemAtCount: u.stock, difference: r ? -u.stock : 0, stockAfter: (u.variant ? r?.variant?.stock : r?.product?.stock) ?? null, note: "Not counted: set to 0" });
    }
  }
  take.results = results;
  take.completedAt = new Date();
  take.completedByName = actor.name;
  take.zeroedUncounted = Boolean(zeroUncounted);
  take.totals = {
    products: results.length,
    missingUnits: results.reduce((t, x) => t + (x.difference < 0 ? -x.difference : 0), 0),
    extraUnits: results.reduce((t, x) => t + (x.difference > 0 ? x.difference : 0), 0),
    unchanged: results.filter((x) => x.difference === 0).length,
  };
  await take.save();
  return take;
}

export async function cancelStockTake(id) {
  const take = await StockTake.findOneAndUpdate({ _id: id, status: "open" }, { $set: { status: "cancelled", completedAt: new Date() } }, { new: true });
  if (!take) throw new StockTakeError("Only an open stock take can be cancelled.");
  return take;
}
