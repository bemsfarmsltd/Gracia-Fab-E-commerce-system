import mongoose from "mongoose";

const reviewSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    name: {
      type: String,
      required: true,
    },

    rating: {
      type: Number,
      required: true,
    },

    comment: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

// One colour of a product. See `variants` below.
const variantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 }, // "Blonde"
    // Swatch shown on the colour picker, e.g. "#C9A15B". Optional.
    swatch: { type: String, trim: true, match: /^#[0-9a-fA-F]{6}$/ },
    // A photo of this exact colour. Without one, the product's photo is used.
    image: { type: String, trim: true },
    // A different price for this colour; empty = the product's price.
    price: { type: Number, min: 0 },
    stock: { type: Number, default: 0, min: 0 },
    // Code GF-000012-2 (printed on its labels), and what a scanner reads:
    // the manufacturer's barcode if it has one, otherwise the code.
    sku: { type: String, trim: true },
    barcode: { type: String, trim: true },
  },
  { _id: true },
);

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      required: true,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    image: {
      type: String,
      required: true,
    },

    // Optional second photo (e.g. a different angle) shown when a shopper
    // hovers the product card — falls back to `image` when not set.
    secondaryImage: {
      type: String,
    },

    // More photos for the product page gallery, after image and
    // secondaryImage (so up to 10 photos in all).
    images: {
      type: [String],
      default: [],
      validate: [(v) => v.length <= 8, "Up to 8 more photos"],
    },

    // Department slug (skincare, haircare, ...) and, inside it, the
    // category slug (serums, bar-soaps, ...). Both are managed in the admin
    // Categories screen; see models/Category.js.
    category: {
      type: String,
      required: true,
    },
    subcategory: { type: String, default: null },

    tags: [String],

    suitableFor: {
      skinType: [String],
      hairType: [String],
      concern: [String],
    },

    brand: {
      type: String,
    },

    // The shop's own code (GF-000123), given to every product, printed on
    // labels as a Code 128 barcode.
    sku: { type: String, trim: true },
    // What a scanner reads: the manufacturer's barcode (EAN-13, UPC…) when
    // the product has one, otherwise the SKU. See services/barcodes.js.
    barcode: { type: String, trim: true },

    // ── Costs (owner only). select: false keeps them out of every query
    // unless asked for with .select("+costPrice"), so the shop and staff never
    // receive them. costPrice is the average cost of what's on the shelf
    // (updated by deliveries, services/costing.js); lastCost the latest price.
    costPrice: { type: Number, min: 0, select: false },
    lastCost: { type: Number, min: 0, select: false },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Supplier", select: false },
    // Reorder when stock falls to this (empty = no reminder).
    reorderLevel: { type: Number, min: 0 },

    // Colours of the same product (e.g. one wig style in Black, Brown and
    // Blonde), each with its own stock, code and optional photo and price.
    // When a product has colours, customers and staff must pick one, and
    // `stock` below is always the sum of the colours' stock (services/stock.js
    // keeps it in step), so "in stock" still works everywhere.
    variants: {
      type: [variantSchema],
      default: [],
    },
    // Numbers the colours' codes: GF-000012-1, -2, … never reused.
    variantSeq: { type: Number, default: 0 },

    // Stock management. Defaults to 0: a product nobody has counted is
    // treated as out of stock rather than given an invented quantity.
    // Counts are entered from the admin dashboard's Inventory tab.
    stock: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Kept in step with `stock` by the pre-save hook below (and by the bulk
    // stock update), so restocking a sold-out product makes it buyable again.
    isInStock: {
      type: Boolean,
      default: false,
    },

    reviews: [reviewSchema],

    isFeatured: {
      type: Boolean,
      default: false,
    },

    rating: {
      type: Number,
      default: 0,
    },

    numReviews: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true },
);

productSchema.index({ category: 1 });
productSchema.index({ subcategory: 1 });
productSchema.index({ tags: 1 });
productSchema.index({ name: "text", description: "text" });
productSchema.index({ isFeatured: 1 });
// One product per code. Partial (not sparse) so products without one yet
// don't clash.
productSchema.index({ sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: "string" } } });
productSchema.index({ barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: "string" } } });
// Colour codes are unique across products (services/barcodes.js also checks
// within a product, which an index can't).
productSchema.index({ "variants.sku": 1 }, { unique: true, partialFilterExpression: { "variants.sku": { $type: "string" } } });
productSchema.index({ "variants.barcode": 1 }, { unique: true, partialFilterExpression: { "variants.barcode": { $type: "string" } } });

productSchema.pre("save", function syncIsInStock(next) {
  if (this.isNew || this.isModified("stock")) {
    this.isInStock = this.stock > 0;
  }
  next();
});

export default mongoose.model("Product", productSchema);
