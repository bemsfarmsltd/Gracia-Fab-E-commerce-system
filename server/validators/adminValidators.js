import { z } from "zod";

export const createProductSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  description: z.string().trim().min(1, "Description is required"),
  price: z.coerce.number().nonnegative("Price cannot be negative"),
  image: z.string().trim().min(1, "Image is required"),
  secondaryImage: z.string().trim().optional(),
  // More photos for the product page gallery (after the main and second photo).
  images: z.array(z.string().trim().min(1).max(500)).max(8, "Up to 8 more photos").optional(),
  category: z.string().trim().min(1, "Department is required"),
  // A category inside the department; "" or null = not sorted yet.
  subcategory: z
    .string()
    .trim()
    .nullable()
    .transform((v) => v || null)
    .optional(),
  brand: z.string().trim().optional(),
  stock: z.coerce.number().int().nonnegative().optional(),
  // "serum, glow" or ["serum", "glow"]; always stored as a list. The
  // Products screen sends a list.
  tags: z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : v.split(",")).map((t) => t.trim()).filter(Boolean))
    .optional(),
  isFeatured: z.boolean().optional(),
  // Colours (services/variants.js): the whole list, in the order to show.
  // Existing ones keep their _id; stock isn't set here (Inventory does that).
  variants: z
    .array(
      z.object({
        _id: z.string().regex(/^[a-f0-9]{24}$/i).optional(),
        name: z.string().trim().min(1, "Give every colour a name").max(40),
        swatch: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Pick a swatch colour").optional().or(z.literal("")),
        image: z.string().trim().max(500).optional().or(z.literal("")),
        price: z.union([z.null(), z.literal(""), z.coerce.number().nonnegative("A colour's price can't be negative")]).optional(),
      }),
    )
    .max(30, "Up to 30 colours")
    .optional(),
});

export const updateProductSchema = createProductSchema.partial();

// Inventory tab: inline edits and CSV uploads both send this.
export const bulkStockSchema = z.object({
  updates: z
    .array(
      z.object({
        id: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid product id"),
        // The colour, for a product with colours.
        variantId: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid colour").optional(),
        stock: z.coerce
          .number()
          .int("Stock must be a whole number")
          .nonnegative("Stock cannot be negative"),
      }),
    )
    .min(1, "No stock changes to save")
    .max(1000),
});

// SVG is deliberately excluded: it can embed <script>, which would let an
// uploaded "product image" execute as stored XSS when someone opens the
// file's URL directly.
export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];

export const uploadImageSchema = z.object({
  imageBase64: z
    .string()
    .min(1, "No image data provided")
    // ~10MB of raw bytes once base64-decoded (base64 is ~4/3 the byte size).
    .max(14_000_000, "Image is too large"),
  mimeType: z.enum(ALLOWED_UPLOAD_MIME_TYPES, {
    errorMap: () => ({
      message: `mimeType must be one of: ${ALLOWED_UPLOAD_MIME_TYPES.join(", ")}`,
    }),
  }),
});
