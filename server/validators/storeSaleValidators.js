import { z } from "zod";
import { STORE_PAYMENT_METHOD_IDS } from "../config/storeSales.js";

const id = z.string().regex(/^[0-9a-f]{24}$/, "Invalid product");

export const createSaleSchema = z.object({
  items: z.array(z.object({
    productId: id,
    // The colour, for a product with colours.
    variantId: z.string().regex(/^[0-9a-f]{24}$/, "Invalid colour").optional(),
    quantity: z.number().int().min(1, "Quantity must be at least 1").max(999),
  })).min(1, "Add at least one product").max(100),
  paymentMethod: z.enum(STORE_PAYMENT_METHOD_IDS, { message: "Choose how the customer paid" }),
  amountTendered: z.number().int().min(0).max(100_000_000).optional(),
  paymentReference: z.string().trim().max(60).optional(),
  discount: z.number().int().min(0).max(100_000_000).optional(),
  discountReason: z.string().trim().max(120).optional(),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, "Enter a valid phone number").optional().or(z.literal("")),
  note: z.string().trim().max(200).optional(),
  // A registered customer picked at the till, to earn loyalty points.
  customerId: z.string().regex(/^[0-9a-f]{24}$/, "Invalid customer").optional(),
  // Loyalty points the customer spends, in blocks of 100 (needs customerId).
  pointsToRedeem: z.number().int().nonnegative().max(1_000_000).optional(),
});

export const voidSaleSchema = z.object({
  reason: z.string().trim().min(3, "Say why the sale is being voided").max(200),
});

// Quick sign-up at the till: name and phone; email optional (blank = none).
export const tillCustomerSchema = z.object({
  name: z.string().trim().min(2, "Enter the customer's name").max(80),
  phone: z.string().trim().min(7, "Enter the customer's phone number").max(20),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email("That email doesn't look right")]).optional(),
});
