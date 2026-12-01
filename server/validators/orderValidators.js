import { z } from "zod";

const orderItemSchema = z.object({
  product: z.string().min(1, "Product id is required"),
  // The colour, for a product with colours.
  variant: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid colour").optional(),
  quantity: z.number().int().positive("Quantity must be a positive number"),
  // price is accepted but ignored server-side — createOrder recalculates
  // every price from the database, never trusting the client.
  price: z.number().optional(),
});

export const createOrderSchema = z.object({
  orderItems: z.array(orderItemSchema).min(1, "No order items"),
  deliveryAddress: z.object({
    fullName: z.string().trim().min(1, "Full name is required"),
    phone: z.string().trim().min(1, "Phone number is required"),
    address: z.string().trim().min(1, "Address is required"),
    city: z.string().trim().min(1, "City is required"),
    state: z.string().trim().min(1, "State is required"),
  }),
  // Accepted for backwards compatibility but ignored — the server sets the
  // delivery fee (see config/shipping.js).
  deliveryPrice: z.number().nonnegative().optional(),
  // Optional discount code; validated and priced on the server.
  voucherCode: z.string().trim().max(30).optional(),
  // Loyalty points to spend, in blocks of 100 (100 points = ₦500 off).
  pointsToRedeem: z.number().int().nonnegative().max(1_000_000).optional(),
});

// The server verifies the reference it generated and stored on the order;
// a reference sent by the client is optional and must match it if present.
export const verifyPaymentSchema = z.object({
  reference: z.string().min(1).optional(),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().min(3, "Give a short reason for the cancellation").max(300),
});

export const markRefundedSchema = z.object({
  reference: z.string().trim().min(3, "Enter the Monnify refund reference").max(100),
  note: z.string().trim().max(300).optional(),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum([
    "pending",
    "paid",
    "processing",
    "shipped",
    "delivered",
    "cancelled",
  ]),
  // Was missing, so zod stripped it and admin notes were silently dropped
  // (including the reason when cancelling from the status menu).
  note: z.string().trim().max(300).optional(),
});

// Admin bulk action: move several orders to one status. Cancelling isn't
// allowed here (it needs a reason per order and may refund).
export const bulkOrderStatusSchema = z.object({
  ids: z.array(z.string().regex(/^[a-f0-9]{24}$/i, "Not a valid order id")).min(1, "Choose at least one order").max(100),
  status: z.enum(["processing", "shipped", "delivered"]),
  note: z.string().trim().max(300).optional(),
});
