import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import Product from "../models/Product.js";
import StockMovement from "../models/StockMovement.js";
import { changeStock, setStockCount, reconcile, StockError } from "../services/stock.js";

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
  await Promise.all([Product.deleteMany({}), StockMovement.deleteMany({})]);
});

export const wig = (o = {}) => Product.create({
  name: "Bone Straight Wig 20\"", description: "d", price: 85000, image: "/product-placeholder.svg", category: "wig",
  variants: [
    { name: "Black", swatch: "#111111", stock: 3 },
    { name: "Brown", swatch: "#6B3E26", stock: 0 },
    { name: "Blonde", swatch: "#D9B26F", stock: 2, price: 90000 },
  ],
  stock: 5,
  ...o,
});

describe("stock for products with colours", () => {
  it("changes one colour and keeps the product's total as the sum", async () => {
    const p = await wig();
    const [black, brown] = p.variants;
    const sold = await changeStock({ productId: p._id, variantId: black._id, change: -2, reason: "store_sale" });
    expect(sold.variant).toMatchObject({ name: "Black", stock: 1 });
    expect(sold.product.stock).toBe(3);
    expect(sold.product.isInStock).toBe(true);
    expect(sold.movement).toMatchObject({ variantName: "Black", change: -2, balanceAfter: 3, variantBalanceAfter: 1 });

    await changeStock({ productId: p._id, variantId: brown._id, change: 4, reason: "received" });
    const now = await Product.findById(p._id).lean();
    expect(now.variants.map((v) => v.stock)).toEqual([1, 4, 2]);
    expect(now.stock).toBe(7);
  });

  it("never takes a colour below 0, even if other colours have stock", async () => {
    const p = await wig();
    expect(await changeStock({ productId: p._id, variantId: p.variants[1]._id, change: -1, reason: "store_sale" })).toBeNull();
    expect((await Product.findById(p._id).lean()).stock).toBe(5);
  });

  it("refuses a change that doesn't say which colour, or names one it doesn't have", async () => {
    const p = await wig();
    await expect(changeStock({ productId: p._id, change: -1, reason: "store_sale" })).rejects.toThrow(/choose which colour/);
    await expect(setStockCount({ productId: p._id, count: 9 })).rejects.toBeInstanceOf(StockError);
    await expect(changeStock({ productId: p._id, variantId: new mongoose.Types.ObjectId(), change: 1, reason: "received" })).rejects.toThrow(/isn't on this product/);
  });

  it("sets a colour to what was counted, and the history adds up", async () => {
    const p = await wig();
    const r = await setStockCount({ productId: p._id, variantId: p.variants[2]._id, count: 6, note: "Counted" });
    expect(r).toMatchObject({ before: 2 });
    expect(r.variant.stock).toBe(6);
    expect(r.product.stock).toBe(9);
    await changeStock({ productId: p._id, variantId: p.variants[0]._id, change: -3, reason: "online_sale" });
    expect(await reconcile(p._id)).toMatchObject({ stock: 6, matches: true });
  });

  it("products without colours work as before", async () => {
    const p = await Product.create({ name: "Shea Butter", description: "d", price: 7500, image: "/x.jpg", category: "bodycare", stock: 4 });
    const r = await changeStock({ productId: p._id, change: -1, reason: "store_sale" });
    expect(r.product.stock).toBe(3);
    expect(r.movement.variant).toBeUndefined();
  });
});

describe("the owner adds and edits colours", async () => {
  const { default: request } = await import("supertest");
  const { default: app } = await import("../app.js");
  const { default: User } = await import("../models/User.js");
  const { default: generateToken } = await import("../utils/generateToken.js");
  const ownerHeaders = async () => {
    const md = await User.findOneAndUpdate({ email: "md@example.com" }, { name: "MD", email: "md@example.com", password: "password123", isAdmin: true }, { upsert: true, new: true });
    return { Authorization: `Bearer ${generateToken(md._id, { isAdmin: true })}` };
  };
  const base = { name: "Body Wave Wig 18\"", description: "Body wave", price: 70000, image: "/product-placeholder.svg", category: "wig", stock: 4, tags: [] };

  it("creates a product with colours: codes for each, starting stock on the first colour", async () => {
    const h = await ownerHeaders();
    const res = await request(app).post("/api/admin/products").set(h).send({
      ...base,
      variants: [{ name: "Black", swatch: "#111111" }, { name: "Brown", swatch: "#6B3E26" }, { name: "Blonde", price: 75000, swatch: "" }],
    }).expect(201);
    expect(res.body.variants.map((v) => [v.name, v.stock])).toEqual([["Black", 4], ["Brown", 0], ["Blonde", 0]]);
    expect(res.body.stock).toBe(4);
    const sku = res.body.sku;
    expect(res.body.variants.map((v) => v.sku)).toEqual([`${sku}-1`, `${sku}-2`, `${sku}-3`]);
    expect(res.body.variants[2]).toMatchObject({ price: 75000 });
    expect(res.body.variants[2].swatch).toBeUndefined();
  });

  it("a colour left at the product's price (null or empty) has no price of its own, so it never sells for 0", async () => {
    const h = await ownerHeaders();
    const res = await request(app).post("/api/admin/products").set(h).send({
      ...base,
      variants: [{ name: "Black", price: null }, { name: "Brown", price: "" }, { name: "Blonde", price: 0 }],
    }).expect(201);
    expect(res.body.variants.map((v) => v.price)).toEqual([undefined, undefined, 0]);
    const edited = await request(app).put(`/api/admin/products/${res.body._id}`).set(h).send({
      variants: res.body.variants.map((v) => ({ _id: v._id, name: v.name, price: null })),
    }).expect(200);
    expect(edited.body.variants.map((v) => v.price)).toEqual([undefined, undefined, undefined]);
  });

  it("keeps up to 8 more photos for the gallery, in order, and refuses a 9th", async () => {
    const h = await ownerHeaders();
    const photos = ["/a.jpg", "/b.jpg"];
    const made = (await request(app).post("/api/admin/products").set(h).send({ ...base, images: photos }).expect(201)).body;
    expect(made.images).toEqual(photos);
    const edited = (await request(app).put(`/api/admin/products/${made._id}`).set(h).send({ images: ["/b.jpg", "/a.jpg", "/c.jpg"] }).expect(200)).body;
    expect(edited.images).toEqual(["/b.jpg", "/a.jpg", "/c.jpg"]);
    // An edit that doesn't send photos leaves them alone.
    expect((await request(app).put(`/api/admin/products/${made._id}`).set(h).send({ price: 71000 }).expect(200)).body.images).toHaveLength(3);
    const nine = Array.from({ length: 9 }, (_, i) => `/p${i}.jpg`);
    const refused = await request(app).put(`/api/admin/products/${made._id}`).set(h).send({ images: nine }).expect(400);
    expect(JSON.stringify(refused.body)).toMatch(/Up to 8 more photos/);
  });

  it("renames, re-orders, adds and removes colours without losing stock history", async () => {
    const h = await ownerHeaders();
    const made = (await request(app).post("/api/admin/products").set(h).send({ ...base, variants: [{ name: "Black" }, { name: "Brown" }] })).body;
    const [black, brown] = made.variants;
    await request(app).put("/api/admin/products/stock").set(h).send({ updates: [{ id: made._id, variantId: brown._id, stock: 3 }] }).expect(200);

    // Rename Black → Jet Black, put Brown first, add Burgundy, keep both.
    const edited = await request(app).put(`/api/admin/products/${made._id}`).set(h).send({
      variants: [{ _id: brown._id, name: "Brown" }, { _id: black._id, name: "Jet Black", swatch: "#000000" }, { name: "Burgundy" }],
    }).expect(200);
    expect(edited.body.variants.map((v) => [v.name, v.stock])).toEqual([["Brown", 3], ["Jet Black", 4], ["Burgundy", 0]]);
    expect(edited.body.variants[2].sku).toBe(`${made.sku}-3`);
    expect(edited.body.stock).toBe(7);

    // Remove Brown (3 in stock): it's counted to 0 first, so history still adds up.
    const removed = await request(app).put(`/api/admin/products/${made._id}`).set(h).send({
      variants: [{ _id: black._id, name: "Jet Black" }, { _id: edited.body.variants[2]._id, name: "Burgundy" }],
    }).expect(200);
    expect(removed.body.variants.map((v) => v.name)).toEqual(["Jet Black", "Burgundy"]);
    expect(removed.body.stock).toBe(4);
    const mv = await StockMovement.findOne({ variantName: "Brown", reason: "correction" }).lean();
    expect(mv).toMatchObject({ change: -3, note: 'Colour "Brown" removed' });
    expect(await reconcile(made._id)).toMatchObject({ stock: 4, matches: true });
  });

  it("refuses two colours with the same name, and a total edit on a product with colours", async () => {
    const h = await ownerHeaders();
    const before = await Product.countDocuments();
    await request(app).post("/api/admin/products").set(h).send({ ...base, variants: [{ name: "Black" }, { name: "black" }] }).expect(400);
    expect(await Product.countDocuments()).toBe(before); // nothing half-made
    const made = (await request(app).post("/api/admin/products").set(h).send({ ...base, variants: [{ name: "Black" }] })).body;
    // The product form's stock box is ignored for products with colours.
    const r = await request(app).put(`/api/admin/products/${made._id}`).set(h).send({ stock: 99 }).expect(200);
    expect(r.body.stock).toBe(4);
    // Inventory without a colour is refused.
    const bad = await request(app).put("/api/admin/products/stock").set(h).send({ updates: [{ id: made._id, stock: 9 }] });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/choose which colour/);
  });
});

describe("selling and counting colours", async () => {
  const { default: request } = await import("supertest");
  const { default: app } = await import("../app.js");
  const { default: User } = await import("../models/User.js");
  const { default: Order } = await import("../models/Order.js");
  const { default: StoreSale } = await import("../models/StoreSale.js");
  const { default: StockTake } = await import("../models/StockTake.js");
  const { default: Supplier } = await import("../models/Supplier.js");
  const { default: Counter } = await import("../models/Counter.js");
  const { default: generateToken } = await import("../utils/generateToken.js");
  const { markOrderPaid } = await import("../services/orderPayment.js");
  const { findByCode } = await import("../services/barcodes.js");
  const auth = (u) => ({ Authorization: `Bearer ${generateToken(u._id, { isAdmin: Boolean(u.isAdmin || u.role === "staff") })}` });
  const people = async () => {
    await Promise.all([User.deleteMany({}), Order.deleteMany({}), StoreSale.deleteMany({}), StockTake.deleteMany({}), Counter.deleteMany({})]);
    const md = await User.create({ name: "MD", email: "md@example.com", password: "password123", isAdmin: true });
    const buyer = await User.create({ name: "Ada", email: "ada@example.com", password: "password123" });
    return { md, buyer };
  };
  const address = { fullName: "Ada", phone: "08030000000", address: "1 St", city: "Umuahia", state: "Abia" };
  const level = async (p, i) => (await Product.findById(p._id).lean()).variants[i].stock;

  it("an online order picks a colour: its price and photo, its stock at payment, back on cancel", async () => {
    const { md, buyer } = await people();
    const p = await wig({ variants: [{ name: "Black", stock: 3 }, { name: "Blonde", stock: 2, price: 90000, image: "https://res.cloudinary.com/dyzkjerez/blonde.jpg" }] });
    const blonde = p.variants[1];
    // No colour, a colour it doesn't have, or more than the colour has: refused.
    expect((await request(app).post("/api/orders").set(auth(buyer)).send({ orderItems: [{ product: String(p._id), quantity: 1 }], deliveryAddress: address })).body.message).toMatch(/Choose a colour/);
    expect((await request(app).post("/api/orders").set(auth(buyer)).send({ orderItems: [{ product: String(p._id), variant: String(blonde._id), quantity: 3 }], deliveryAddress: address })).body.message).toMatch(/in Blonde only has 2 left/);

    const res = await request(app).post("/api/orders").set(auth(buyer)).send({ orderItems: [{ product: String(p._id), variant: String(blonde._id), quantity: 1 }], deliveryAddress: address }).expect(201);
    expect(res.body.orderItems[0]).toMatchObject({ variantName: "Blonde", price: 90000, image: "https://res.cloudinary.com/dyzkjerez/blonde.jpg" });
    expect(res.body.itemsPrice).toBe(90000);

    await markOrderPaid({ _id: res.body._id }, { channel: "CARD" });
    expect(await level(p, 1)).toBe(1);
    expect(await level(p, 0)).toBe(3);
    await request(app).put(`/api/admin/orders/${res.body._id}/cancel`).set(auth(md)).send({ reason: "Customer asked" }).expect(200);
    expect(await level(p, 1)).toBe(2);
  });

  it("the till sells a colour (scanned by its own label), and voiding puts it back", async () => {
    const { md } = await people();
    const made = (await request(app).post("/api/admin/products").set(auth(md)).send({ name: "Kinky Curl Wig", description: "d", price: 60000, image: "/product-placeholder.svg", category: "wig", stock: 5, tags: [], variants: [{ name: "Black" }, { name: "Burgundy", price: 65000 }] })).body;
    const burgundy = made.variants[1];
    await request(app).put("/api/admin/products/stock").set(auth(md)).send({ updates: [{ id: made._id, variantId: burgundy._id, stock: 2 }] }).expect(200);

    // Its label code finds the product with the colour.
    const found = await request(app).get(`/api/admin/products/lookup?code=${burgundy.sku.toLowerCase()}`).set(auth(md)).expect(200);
    expect(found.body.variant).toMatchObject({ name: "Burgundy" });
    expect((await findByCode(made.sku)).variant).toBeNull();

    const sale = await request(app).post("/api/admin/sales").set(auth(md)).send({ items: [{ productId: made._id, variantId: burgundy._id, quantity: 2 }], paymentMethod: "card" }).expect(201);
    expect(sale.body.items[0]).toMatchObject({ variantName: "Burgundy", unitPrice: 65000, lineTotal: 130000 });
    expect(await level({ _id: made._id }, 1)).toBe(0);
    expect((await request(app).post("/api/admin/sales").set(auth(md)).send({ items: [{ productId: made._id, quantity: 1 }], paymentMethod: "card" })).body.message).toMatch(/Choose a colour/);
    await request(app).post(`/api/admin/sales/${sale.body._id}/void`).set(auth(md)).send({ reason: "Wrong colour" }).expect(200);
    expect(await level({ _id: made._id }, 1)).toBe(2);
  });

  it("a stock take counts each colour, and applies each colour's difference", async () => {
    const { md } = await people();
    const p = await wig({ variants: [{ name: "Black", stock: 3, sku: "GF-000777-1", barcode: "GF-000777-1" }, { name: "Brown", stock: 4, sku: "GF-000777-2", barcode: "GF-000777-2" }] });
    const take = (await request(app).post("/api/admin/stocktakes").set(auth(md)).send({ name: "Wigs" }).expect(201)).body;
    // The product's own code isn't enough; the colour's label is.
    await request(app).post(`/api/admin/stocktakes/${take._id}/scan`).set(auth(md)).send({ code: "GF-000777-1" }).expect(200);
    const second = await request(app).post(`/api/admin/stocktakes/${take._id}/scan`).set(auth(md)).send({ code: "gf000777-1" }).expect(200);
    // The reply names the colour and its own running count.
    expect(second.body).toMatchObject({ product: { variantName: "Black" }, counted: 2 });
    await request(app).put(`/api/admin/stocktakes/${take._id}/lines/${p._id}?variant=${p.variants[1]._id}`).set(auth(md)).send({ counted: 5 }).expect(200);
    const cur = (await request(app).get(`/api/admin/stocktakes/${take._id}`).set(auth(md))).body;
    const lines = cur.preview?.lines || cur.lines;
    expect(lines.map((l) => [l.variantName, l.counted, l.systemAtCount])).toEqual([["Black", 2, 3], ["Brown", 5, 4]]);

    await request(app).post(`/api/admin/stocktakes/${take._id}/complete`).set(auth(md)).send({}).expect(200);
    const after = await Product.findById(p._id).lean();
    expect(after.variants.map((v) => v.stock)).toEqual([2, 5]);
    expect(after.stock).toBe(7);
  });

  it("deliveries and write-offs name the colour", async () => {
    const { md } = await people();
    const p = await wig();
    const supplier = await Supplier.create({ name: "Hair Hub" });
    const noColour = await request(app).post("/api/admin/purchases").set(auth(md)).send({ supplierId: String(supplier._id), items: [{ productId: String(p._id), quantity: 2, unitCost: 40000 }] });
    expect(noColour.status).toBe(400);
    expect(noColour.body.message).toMatch(/choose which colour was delivered/);
    await request(app).post("/api/admin/purchases").set(auth(md)).send({ supplierId: String(supplier._id), items: [{ productId: String(p._id), variantId: String(p.variants[1]._id), quantity: 2, unitCost: 40000 }] }).expect(201);
    expect(await level(p, 1)).toBe(2);

    const off = await request(app).post("/api/admin/stock/movements").set(auth(md)).send({ productId: String(p._id), variantId: String(p.variants[0]._id), reason: "damaged", quantity: 1, note: "Torn lace" }).expect(201);
    expect(off.body).toMatchObject({ variantStock: 2, movement: { variantName: "Black" } });
  });
});
