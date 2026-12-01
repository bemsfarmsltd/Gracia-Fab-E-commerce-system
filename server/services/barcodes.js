import Product from "../models/Product.js";
import { nextNumber } from "../models/Counter.js";

// Product codes and barcodes.
// - Every product gets a shop code (SKU) like GF-000123. Unless it has a
//   manufacturer barcode, its barcode is the SKU, printed as Code 128.
// - A manufacturer barcode (EAN-13, UPC-A, EAN-8, GTIN-14) is checked with
//   its check digit, so a mistyped number is refused.

export const formatSku = (n) => `GF-${String(n).padStart(6, "0")}`;

// GS1 check digit (EAN-8/13, UPC-A, GTIN-14): weights 3,1,3,1… from the right,
// not counting the check digit itself.
export function gtinIsValid(digits) {
  if (!/^\d+$/.test(digits) || ![8, 12, 13, 14].includes(digits.length)) return false;
  const body = digits.slice(0, -1).split("").reverse().map(Number);
  const sum = body.reduce((t, d, i) => t + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

const GTIN_TYPES = { 8: "EAN-8", 12: "UPC-A", 13: "EAN-13", 14: "GTIN-14" };

// { ok, code, type } or { ok: false, message }.
export function checkBarcode(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return { ok: false, message: "Enter a barcode" };
  const digits = raw.replace(/[\s-]/g, "");
  if (/^\d+$/.test(digits) && GTIN_TYPES[digits.length]) {
    return gtinIsValid(digits)
      ? { ok: true, code: digits, type: GTIN_TYPES[digits.length] }
      : { ok: false, message: `That ${GTIN_TYPES[digits.length]} number doesn't check out (last digit). Check it against the packaging.` };
  }
  // Anything else must be printable as Code 128.
  if (!/^[\x21-\x7E][\x20-\x7E]{2,38}[\x21-\x7E]$/.test(raw)) {
    return { ok: false, message: "Use 4 to 40 letters, numbers or symbols, or a 8, 12, 13 or 14-digit product barcode" };
  }
  return { ok: true, code: raw.toUpperCase(), type: "Code 128" };
}

export const barcodeType = (code) => {
  const c = String(code || "");
  return /^\d+$/.test(c) && GTIN_TYPES[c.length] && gtinIsValid(c) ? GTIN_TYPES[c.length] : "Code 128";
};

// Gives a product a SKU (and, if it has no barcode, uses the SKU as one).
// Only fills what's empty; safe to call again.
export async function assignSku(productId) {
  const product = await Product.findById(productId).select("sku barcode").lean();
  if (!product || product.sku) return product;
  const sku = formatSku(await nextNumber("productSku"));
  const set = { sku };
  if (!product.barcode) set.barcode = sku;
  return Product.findOneAndUpdate({ _id: productId, sku: { $exists: false } }, { $set: set }, { new: true }).lean();
}

// "GF-12-3", "gf000012-3" → "GF-000012-3"; "GF-12" → "GF-000012"; else null.
function skuFrom(upper) {
  const m = upper.match(/^GF-?(\d{1,6})(?:-(\d{1,4}))?$/);
  if (!m) return null;
  return m[2] ? `${formatSku(Number(m[1]))}-${Number(m[2])}` : formatSku(Number(m[1]));
}

// The product a scanned or typed code belongs to: its barcode, or its SKU
// typed in any case, with or without the dash. A colour's code (GF-000012-2
// or its own barcode) finds the product with `variant` set to that colour.
export async function findByCode(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return null;
  const digits = raw.replace(/[\s-]/g, "");
  const upper = raw.toUpperCase();
  const sku = skuFrom(upper);
  const codes = [...new Set([raw, upper, digits, ...(sku ? [sku] : [])])];
  const fields = "name price stock image sku barcode category brand variants";
  const product = await Product.findOne({ $or: [{ barcode: { $in: codes } }, { sku: { $in: codes } }] }).select(fields).lean();
  if (product) return { ...product, variant: null };
  const owner = await Product.findOne({ $or: [{ "variants.barcode": { $in: codes } }, { "variants.sku": { $in: codes } }] }).select(fields).lean();
  if (!owner) return null;
  const variant = owner.variants.find((v) => codes.includes(v.barcode) || codes.includes(v.sku));
  return { ...owner, variant };
}

// Is this code used by any other product or colour? Returns the name using it.
export async function codeTakenBy(code, { productId, variantId } = {}) {
  const others = await Product.find({
    $or: [{ barcode: code }, { sku: code }, { "variants.barcode": code }, { "variants.sku": code }],
  }).select("name barcode sku variants").lean();
  for (const p of others) {
    const sameProduct = String(p._id) === String(productId);
    if ((p.barcode === code || p.sku === code) && !(sameProduct && !variantId)) return p.name;
    for (const v of p.variants || []) {
      if ((v.barcode === code || v.sku === code) && !(sameProduct && String(v._id) === String(variantId))) return `${p.name} (${v.name})`;
    }
  }
  return null;
}
