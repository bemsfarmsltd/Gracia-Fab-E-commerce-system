import mongoose from "mongoose";
import Product from "../models/Product.js";
import { setStockCount } from "./stock.js";

// Adding, editing and removing a product's colours (product.variants) from
// the admin product form. Stock never changes here except as stock changes
// (services/stock.js), so history always adds up:
// - A new colour starts at 0 and gets its own code (GF-000012-3).
// - Giving colours to a product that already has stock moves that stock onto
//   the first colour (the total doesn't change).
// - Removing a colour that still has stock first counts it to 0.
// - Name, swatch, photo and price edits are separate updates that never
//   touch stock, so they're safe even while the colour is selling.

export class VariantError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const MAX_VARIANTS = 30;
const clean = (v) => ({
  name: String(v.name || "").trim(),
  swatch: v.swatch ? String(v.swatch).trim() : undefined,
  image: v.image ? String(v.image).trim() : undefined,
  price: v.price === "" || v.price === null || v.price === undefined ? undefined : Number(v.price),
});

// Checks a colour list before anything is saved (throws a VariantError).
export function checkVariantList(incoming) {
  const list = (incoming || []).map((v) => ({ ...clean(v), _id: v._id ? String(v._id) : null }));
  if (list.length > MAX_VARIANTS) throw new VariantError(`Up to ${MAX_VARIANTS} colours`);
  const names = list.map((v) => v.name.toLowerCase());
  if (names.some((n) => !n)) throw new VariantError("Give every colour a name");
  if (new Set(names).size !== names.length) throw new VariantError("Two colours have the same name");
  for (const v of list) {
    if (v.swatch && !/^#[0-9a-fA-F]{6}$/.test(v.swatch)) throw new VariantError(`"${v.name}": pick a swatch colour, or leave it empty`);
    if (v.price !== undefined && !(v.price >= 0)) throw new VariantError(`"${v.name}": the price must be 0 or more`);
  }
  return list;
}

// incoming: [{ _id?, name, swatch?, image?, price? }] in the order to show.
// Returns the updated product.
export async function applyVariants(productId, incoming, actor) {
  const list = checkVariantList(incoming);

  const product = await Product.findById(productId).select("sku stock variants variantSeq").lean();
  if (!product) throw new VariantError("Product not found", 404);
  const current = product.variants || [];
  const currentIds = new Set(current.map((v) => String(v._id)));
  for (const v of list) {
    if (v._id && !currentIds.has(v._id)) throw new VariantError("A colour was removed by someone else. Reload and try again.", 409);
  }

  // 1. Removed colours: count them to 0 (recorded in Stock History), then take them off.
  const keepIds = new Set(list.filter((v) => v._id).map((v) => v._id));
  const removed = current.filter((v) => !keepIds.has(String(v._id)));
  for (const v of removed) {
    if ((Number(v.stock) || 0) > 0) {
      await setStockCount({ productId, variantId: v._id, count: 0, reason: "correction", note: `Colour "${v.name}" removed`, actor });
    }
  }
  if (removed.length) {
    await Product.updateOne({ _id: productId }, { $pull: { variants: { _id: { $in: removed.map((v) => v._id) } } } });
  }

  // 2. Edits to kept colours: only their details, never stock.
  for (const v of list.filter((x) => x._id)) {
    const set = { "variants.$.name": v.name };
    const unset = {};
    for (const k of ["swatch", "image", "price"]) {
      if (v[k] === undefined) unset[`variants.$.${k}`] = "";
      else set[`variants.$.${k}`] = v[k];
    }
    await Product.updateOne({ _id: productId, "variants._id": v._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  }

  // 3. New colours: stock 0 and a code each. A product getting its first
  // colours hands its existing stock to the first one (same total).
  const added = list.filter((x) => !x._id);
  for (const v of added) v._newId = new mongoose.Types.ObjectId();
  if (added.length) {
    const hadNone = current.length - removed.length === 0;
    let seq = product.variantSeq || 0;
    const docs = added.map(({ _id: _unused, _newId, ...v }) => {
      seq += 1;
      const code = product.sku ? `${product.sku}-${seq}` : undefined;
      return { _id: _newId, ...v, stock: 0, ...(code ? { sku: code, barcode: code } : {}) };
    });
    for (const d of docs) for (const k of ["swatch", "image", "price"]) if (d[k] === undefined) delete d[k];
    if (hadNone) {
      // In one update, so a sale can't slip in between: first colour takes the stock.
      await Product.updateOne({ _id: productId }, [
        {
          $set: {
            variants: docs.map((d, i) => (i === 0 ? { ...d, stock: { $ifNull: ["$stock", 0] } } : d)),
            variantSeq: seq,
          },
        },
      ]);
    } else {
      await Product.updateOne({ _id: productId }, { $push: { variants: { $each: docs } }, $set: { variantSeq: seq } });
    }
  }

  // 4. The order shown, and the total kept as the sum of the colours. The
  // re-order reads the colours inside the update itself, so a sale that
  // happens meanwhile is never overwritten.
  const orderedIds = list.map((v) => new mongoose.Types.ObjectId(String(v._id || v._newId)));
  await Product.updateOne({ _id: productId }, [
    {
      $set: {
        variants: {
          $filter: {
            input: {
              $map: {
                input: orderedIds,
                as: "id",
                in: { $first: { $filter: { input: "$variants", as: "v", cond: { $eq: ["$$v._id", "$$id"] } } } },
              },
            },
            as: "x",
            cond: { $ne: ["$$x", null] },
          },
        },
      },
    },
    { $set: { stock: { $cond: [{ $gt: [{ $size: "$variants" }, 0] }, { $sum: "$variants.stock" }, "$stock"] } } },
    { $set: { isInStock: { $gt: ["$stock", 0] } } },
  ]);
  return Product.findById(productId);
}

// The colour a customer or staff picked, checked against the product.
// Returns { variant, price, image } or throws a message for them.
export function pickVariant(product, variantId) {
  const variants = product.variants || [];
  if (!variants.length) {
    if (variantId) throw new VariantError(`"${product.name}" doesn't come in colours`);
    return { variant: null, price: product.price, image: product.image };
  }
  if (!variantId) throw new VariantError(`Choose a colour for "${product.name}"`);
  const variant = variants.find((v) => String(v._id) === String(variantId));
  if (!variant) throw new VariantError(`That colour of "${product.name}" isn't available any more`);
  return { variant, price: variant.price ?? product.price, image: variant.image || product.image };
}
