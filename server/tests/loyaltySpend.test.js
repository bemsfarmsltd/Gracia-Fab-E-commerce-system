import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import app from "../app.js";
import User from "../models/User.js";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import StoreSale from "../models/StoreSale.js";
import Counter from "../models/Counter.js";
import generateToken from "../utils/generateToken.js";
import { markOrderPaid } from "../services/orderPayment.js";
import { expireUnpaidOrders } from "../services/orderCleanup.js";
import { maxRedeemable, checkRedeem } from "../services/loyaltyPoints.js";

let mongod;
beforeAll(async () => {
  process.env.JWT_SECRET = "test-jwt-secret";
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});
beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Product.deleteMany({}), Order.deleteMany({}), StoreSale.deleteMany({}), Counter.deleteMany({})]);
});

const deliveryAddress = { fullName: "Ada Buyer", phone: "08030000000", address: "1 St", city: "Umuahia", state: "Abia" };
const bearer = (u) => ({ Authorization: `Bearer ${generateToken(u._id, { isAdmin: Boolean(u.isAdmin || u.role === "staff") })}` });
const customer = (points) => User.create({ name: "Ada", email: "ada@example.com", password: "password123", loyaltyPoints: points });
const product = (price = 7500, stock = 10) => Product.create({ name: "Shea Butter", description: "d", price, image: "/x.jpg", category: "bodycare", stock });
const placeOrder = (u, p, body = {}) =>
  request(app).post("/api/orders").set(bearer(u)).send({ orderItems: [{ product: String(p._id), quantity: 2 }], deliveryAddress, ...body });
const balance = async (u) => (await User.findById(u._id).lean()).loyaltyPoints;
const lastHistory = async (u) => (await User.findById(u._id).lean()).pointsHistory.at(-1);

describe("the points rule", () => {
  it("spends whole blocks of 100, no more than the balance or the items' cost", () => {
    expect(maxRedeemable(450, 100000)).toBe(400);
    expect(maxRedeemable(5000, 1200)).toBe(200); // ₦1,200 of items → 200 points (₦1,000)
    expect(maxRedeemable(50, 100000)).toBe(0);
    expect(checkRedeem(0, 500, 9000)).toBe(0);
    expect(() => checkRedeem(150, 500, 9000)).toThrow(/blocks of 100/);
    expect(() => checkRedeem(600, 500, 9000)).toThrow(/Only 500 points/);
    expect(() => checkRedeem(300, 500, 1000)).toThrow(/more points than this order can use/);
  });
});

describe("spending points on an online order", () => {
  it("takes ₦500 per 100 points off the items, takes the points at once, and earns on what's paid", async () => {
    const u = await customer(450);
    const p = await product(7500);
    const res = await placeOrder(u, p, { pointsToRedeem: 400 }).expect(201);
    // ₦15,000 items − ₦2,000 points + ₦2,500 delivery
    expect(res.body).toMatchObject({ itemsPrice: 15000, pointsRedeemed: 400, pointsDiscount: 2000, totalPrice: 15500 });
    expect(await balance(u)).toBe(50);
    expect(await lastHistory(u)).toMatchObject({ points: -400, type: "redeem" });

    await markOrderPaid({ _id: res.body._id }, { channel: "CARD" });
    // Spent points stay spent once paid (points earned go on through the job queue).
    expect(await balance(u)).toBe(50);
  });

  it("refuses odd amounts, more than the balance, or more than the items cost; points never cover delivery", async () => {
    const u = await customer(5000);
    const cheap = await product(500); // 2 × ₦500 = ₦1,000 of items
    expect((await placeOrder(u, cheap, { pointsToRedeem: 150 })).status).toBe(400);
    expect((await placeOrder(u, cheap, { pointsToRedeem: 300 })).body.message).toMatch(/more points than this order can use/);
    const ok = await placeOrder(u, cheap, { pointsToRedeem: 200 }).expect(201);
    expect(ok.body.totalPrice).toBe(2500); // delivery is still paid
    const poor = await User.create({ name: "Bo", email: "bo@example.com", password: "password123", loyaltyPoints: 90 });
    expect((await placeOrder(poor, cheap, { pointsToRedeem: 100 })).body.message).toMatch(/Only 90 points/);
    expect(await Order.countDocuments({ user: poor._id })).toBe(0);
  });

  it("gives spent points back when the order is cancelled, unpaid or paid", async () => {
    const u = await customer(500);
    const owner = await User.create({ name: "MD", email: "md@example.com", password: "password123", isAdmin: true });
    const p = await product(7500);

    const unpaid = await placeOrder(u, p, { pointsToRedeem: 200 }).expect(201);
    expect(await balance(u)).toBe(300);
    await request(app).put(`/api/admin/orders/${unpaid.body._id}/cancel`).set(bearer(owner)).send({ reason: "Customer asked" }).expect(200);
    expect(await balance(u)).toBe(500);
    expect(await lastHistory(u)).toMatchObject({ points: 200, type: "returned" });

    const paid = await placeOrder(u, p, { pointsToRedeem: 300 }).expect(201);
    await markOrderPaid({ _id: paid.body._id }, { channel: "CARD" });
    await request(app).put(`/api/admin/orders/${paid.body._id}/cancel`).set(bearer(owner)).send({ reason: "Out of stock" }).expect(200);
    const after = await User.findById(u._id).lean();
    // Spent 300 come back; the refund is the discounted total.
    expect(after.pointsHistory.some((h) => h.type === "returned" && h.points === 300)).toBe(true);
    expect((await Order.findById(paid.body._id)).refund).toMatchObject({ status: "pending", amount: 15000 - 1500 + 2500 });
  });

  it("gives them back when an unpaid order is cancelled automatically after 48 hours", async () => {
    const u = await customer(300);
    const p = await product(7500);
    const res = await placeOrder(u, p, { pointsToRedeem: 300 }).expect(201);
    // createdAt is fixed by Mongoose, so age the order in the collection itself.
    await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(res.body._id) }, { $set: { createdAt: new Date(Date.now() - 49 * 3600 * 1000) } });
    const result = await expireUnpaidOrders();
    expect(result.cancelled).toBe(1);
    expect(await balance(u)).toBe(300);
  });

  it("can't spend the same points twice at once", async () => {
    const u = await customer(200);
    const p = await product(7500);
    const [a, b] = await Promise.all([placeOrder(u, p, { pointsToRedeem: 200 }), placeOrder(u, p, { pointsToRedeem: 200 })]);
    expect([a.status, b.status].sort()).toEqual([201, 400]);
    expect(await balance(u)).toBe(0);
    expect(await Order.countDocuments({ pointsRedeemed: 200 })).toBe(1);
  });

  it("the old redeem endpoint is gone", async () => {
    const u = await customer(500);
    expect((await request(app).post("/api/loyalty/redeem").set(bearer(u)).send({ pointsToRedeem: 100 })).status).toBe(404);
    expect(await balance(u)).toBe(500);
  });
});

describe("spending points at the till", () => {
  const staff = () => User.create({ name: "Chioma", email: "chioma@example.com", password: "password123", role: "staff" });

  it("takes points off the sale, earns on what's paid, and voiding gives them back", async () => {
    const s = await staff();
    const owner = await User.create({ name: "MD", email: "md@example.com", password: "password123", isAdmin: true });
    const u = await customer(350);
    const p = await product(7500);
    const sale = await request(app).post("/api/admin/sales").set(bearer(s))
      .send({ items: [{ productId: String(p._id), quantity: 2 }], paymentMethod: "cash", amountTendered: 14000, customerId: String(u._id), pointsToRedeem: 300 }).expect(201);
    // ₦15,000 − ₦1,500 → ₦13,500 paid, 135 points earned on it.
    expect(sale.body).toMatchObject({ subtotal: 15000, pointsRedeemed: 300, pointsDiscount: 1500, total: 13500, change: 500, pointsAwarded: 135, customerPoints: 185 });
    expect(await balance(u)).toBe(185);

    await request(app).post(`/api/admin/sales/${sale.body._id}/void`).set(bearer(owner)).send({ reason: "Rang up twice" }).expect(200);
    expect(await balance(u)).toBe(350);
  });

  it("needs the customer's account and enough points", async () => {
    const s = await staff();
    const u = await customer(150);
    const p = await product(7500);
    const sell = (body) => request(app).post("/api/admin/sales").set(bearer(s)).send({ items: [{ productId: String(p._id), quantity: 1 }], paymentMethod: "card", ...body });
    expect((await sell({ pointsToRedeem: 100 })).body.message).toMatch(/Pick the customer's account/);
    expect((await sell({ customerId: String(u._id), pointsToRedeem: 200 })).body.message).toMatch(/Only 150 points/);
    expect((await Product.findById(p._id)).stock).toBe(10);
  });

  it("counts points spent as discounts in the sales and profit figures", async () => {
    const s = await staff();
    const owner = await User.create({ name: "MD", email: "md@example.com", password: "password123", isAdmin: true });
    const u = await customer(200);
    const p = await product(7500);
    await request(app).post("/api/admin/sales").set(bearer(s))
      .send({ items: [{ productId: String(p._id), quantity: 1 }], paymentMethod: "card", customerId: String(u._id), pointsToRedeem: 200 }).expect(201);
    const report = await request(app).get("/api/admin/reports/sales?months=1").set(bearer(owner)).expect(200);
    expect(report.body.months.at(-1)).toMatchObject({ shopRevenue: 6500, discounts: 1000 });
  });
});
