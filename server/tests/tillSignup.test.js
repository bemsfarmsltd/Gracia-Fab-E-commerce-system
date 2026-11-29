import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

// Capture emails instead of sending them; the real sendEmail's guard is
// checked separately below.
const sent = [];
vi.mock("../services/emailService.js", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, realSendEmail: real.sendEmail, sendEmail: vi.fn(async (msg) => { sent.push(msg); }) };
});

const { default: app } = await import("../app.js");
const { default: User } = await import("../models/User.js");
const { default: Product } = await import("../models/Product.js");
const { default: StoreSale } = await import("../models/StoreSale.js");
const { default: Counter } = await import("../models/Counter.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const emailService = await import("../services/emailService.js");
const { normalizeNgPhone, isPlaceholderEmail } = await import("../utils/customerContact.js");

let mongod;
beforeAll(async () => {
  process.env.JWT_SECRET = "test-jwt-secret";
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await User.syncIndexes();
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});
beforeEach(async () => {
  sent.length = 0;
  await Promise.all([User.deleteMany({}), Product.deleteMany({}), StoreSale.deleteMany({}), Counter.deleteMany({})]);
});

const bearer = (u) => ({ Authorization: `Bearer ${generateToken(u._id, { isAdmin: true })}` });
const staff = () => User.create({ name: "Chioma", email: "chioma@example.com", password: "password123", role: "staff" });
const signUp = (s, body) => request(app).post("/api/admin/sales/customers").set(bearer(s)).send(body);
const tokenFrom = (msg) => msg?.html.match(/set-password\?token=([0-9a-f]{64})/)?.[1];

describe("phone numbers", () => {
  it("treats the usual ways of writing a Nigerian mobile number as one", () => {
    for (const p of ["0803 111 2233", "+234 803 111 2233", "2348031112233", "803-111-2233"]) expect(normalizeNgPhone(p)).toBe("2348031112233");
    expect(normalizeNgPhone("12345")).toBeNull();
    expect(normalizeNgPhone("0103 111 2233")).toBeNull();
  });
});

describe("quick sign-up at the till", () => {
  it("signs up a walk-in with name and phone only; they earn points and staff find them by phone", async () => {
    const s = await staff();
    const res = await signUp(s, { name: "Amaka Eze", phone: "0803 111 2233" }).expect(201);
    expect(res.body).toMatchObject({ status: "created", welcomeSent: false, customer: { name: "Amaka Eze", email: null, phone: "0803 111 2233", points: 0 } });
    const user = await User.findById(res.body.customer._id).lean();
    expect(user).toMatchObject({ phone: "2348031112233", signedUpVia: "till", signedUpBy: s._id });
    expect(isPlaceholderEmail(user.email)).toBe(true);
    expect(sent).toHaveLength(0);

    const found = await request(app).get("/api/admin/sales/customers?q=08031112233").set(bearer(s)).expect(200);
    expect(found.body).toEqual([expect.objectContaining({ name: "Amaka Eze", phone: "0803 111 2233", email: null })]);
    // Part of the number works too, written any way.
    expect((await request(app).get("/api/admin/sales/customers?q=0803%20111").set(bearer(s))).body).toHaveLength(1);
    expect((await request(app).get("/api/admin/sales/customers?q=%2B234803111").set(bearer(s))).body).toHaveLength(1);

    const shea = await Product.create({ name: "Shea Butter", description: "d", price: 7500, image: "/x.jpg", category: "bodycare", stock: 3 });
    const sale = await request(app).post("/api/admin/sales").set(bearer(s))
      .send({ items: [{ productId: String(shea._id), quantity: 2 }], paymentMethod: "cash", amountTendered: 15000, customerId: res.body.customer._id }).expect(201);
    expect(sale.body).toMatchObject({ pointsAwarded: 150, customerPoints: 150, customerName: "Amaka Eze" });
  });

  it("with an email, sends a link to choose a password, which then signs them in online", async () => {
    const s = await staff();
    const res = await signUp(s, { name: "Bisi Ade", phone: "08091234567", email: "Bisi@Example.com" }).expect(201);
    expect(res.body).toMatchObject({ status: "created", welcomeSent: true, customer: { email: "bisi@example.com" } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "bisi@example.com", subject: "Your Gracia Fab account is ready" });
    const token = tokenFrom(sent[0]);
    expect(sent[0].html).toContain(`/set-password?token=${token}`);
    expect(sent[0].html).not.toContain("/admin/set-password");

    await request(app).post("/api/auth/set-password").send({ token, password: "newpassword1" }).expect(200);
    const login = await request(app).post("/api/auth/login").send({ email: "bisi@example.com", password: "newpassword1" });
    expect(login.status).toBe(200); // password accepted (a login code follows)
  });

  it("returns an existing account instead of a duplicate, and adds an email to a phone-only one", async () => {
    const s = await staff();
    const first = await signUp(s, { name: "Amaka Eze", phone: "0803 111 2233" }).expect(201);
    const again = await signUp(s, { name: "Amaka E.", phone: "+2348031112233" }).expect(200);
    expect(again.body).toMatchObject({ status: "existing", customer: { _id: first.body.customer._id, name: "Amaka Eze" } });

    const withEmail = await signUp(s, { name: "Amaka", phone: "08031112233", email: "amaka@example.com" }).expect(200);
    expect(withEmail.body).toMatchObject({ status: "email-added", welcomeSent: true, customer: { _id: first.body.customer._id, email: "amaka@example.com" } });
    expect(await User.countDocuments({ name: /Amaka/ })).toBe(1);

    // Someone who already shops online: found by email, phone saved, no email sent.
    sent.length = 0;
    const online = await User.create({ name: "Ngozi", email: "ngozi@example.com", password: "password123" });
    const n = await signUp(s, { name: "Ngozi", phone: "0705 000 0000", email: "ngozi@example.com" }).expect(200);
    expect(n.body).toMatchObject({ status: "existing", welcomeSent: false, customer: { _id: String(online._id), phone: "0705 000 0000" } });
    expect(sent).toHaveLength(0);
  });

  it("refuses bad numbers, staff details, and a phone and email from two different people", async () => {
    const s = await staff();
    await signUp(s, { name: "X Y", phone: "12345" }).expect(400);
    await signUp(s, { name: "X Y", phone: "08031112233", email: "chioma@example.com" }).expect(400);
    await signUp(s, { name: "A A", phone: "08031112233" }).expect(201);
    await User.create({ name: "Bee B", email: "b@example.com", password: "password123" });
    await signUp(s, { name: "Bee B", phone: "08031112233", email: "b@example.com" }).expect(409);
    await signUp(s, { name: "", phone: "08031112233" }).expect(400);
    await request(app).post("/api/admin/sales/customers").send({ name: "No Login", phone: "08031112233" }).expect(401);
  });

  it("never emails a stand-in address, and hides it from the customer list", async () => {
    const s = await staff();
    await signUp(s, { name: "Amaka Eze", phone: "0803 111 2233" }).expect(201);
    const user = await User.findOne({ name: "Amaka Eze" }).lean();
    // The real sendEmail returns before contacting the provider.
    await expect(emailService.realSendEmail({ to: user.email, subject: "x", html: "x" })).resolves.toBeUndefined();

    const owner = await User.create({ name: "MD", email: "md@example.com", password: "password123", isAdmin: true });
    const list = await request(app).get("/api/admin/customers?search=0803111").set(bearer(owner)).expect(200);
    expect(list.body.customers).toEqual([expect.objectContaining({ name: "Amaka Eze", email: null, phone: "0803 111 2233", signedUpVia: "till" })]);
    const users = await request(app).get("/api/admin/users").set(bearer(owner)).expect(200);
    expect(users.body.find((u) => u.name === "Amaka Eze").email).toBe(null);
  });
});
