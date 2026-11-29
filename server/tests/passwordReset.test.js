import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

// Capture emails instead of sending them.
const sent = [];
vi.mock("../services/emailService.js", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, sendEmail: vi.fn(async (msg) => { sent.push(msg); }) };
});

const { default: app } = await import("../app.js");
const { default: User } = await import("../models/User.js");
const { RESET_SENT_MESSAGE } = await import("../controllers/passwordResetController.js");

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
  sent.length = 0;
  await User.deleteMany({});
});

const tokenFrom = (msg) => msg?.html.match(/set-password\?token=([0-9a-f]{64})&amp;reset=1|set-password\?token=([0-9a-f]{64})&reset=1/)?.slice(1).find(Boolean);
// The email goes out just after the reply.
const waitForEmail = async () => {
  for (let i = 0; i < 50 && sent.length === 0; i += 1) await new Promise((r) => setTimeout(r, 20));
  return sent.at(-1);
};

describe("forgot password", () => {
  it("emails a one-time link that sets a new password and keeps the account", async () => {
    await User.create({ name: "Ada", email: "ada@example.com", password: "oldpassword1", loyaltyPoints: 240 });
    const res = await request(app).post("/api/auth/forgot-password").send({ email: "ADA@example.com" }).expect(200);
    expect(res.body.message).toBe(RESET_SENT_MESSAGE);

    const msg = await waitForEmail();
    expect(msg).toMatchObject({ to: "ada@example.com", subject: "Choose a new Gracia Fab password" });
    const token = tokenFrom(msg);
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    await request(app).post("/api/auth/set-password").send({ token, password: "newpassword1" }).expect(200);
    expect((await request(app).post("/api/auth/login").send({ email: "ada@example.com", password: "newpassword1" })).status).toBe(200);
    expect((await request(app).post("/api/auth/login").send({ email: "ada@example.com", password: "oldpassword1" })).status).toBe(401);
    expect((await User.findOne({ email: "ada@example.com" }).lean()).loyaltyPoints).toBe(240);
    // The link works once.
    expect((await request(app).post("/api/auth/set-password").send({ token, password: "another1" })).status).toBe(400);
  });

  it("gives the same answer for an unknown email and sends nothing", async () => {
    const res = await request(app).post("/api/auth/forgot-password").send({ email: "nobody@example.com" }).expect(200);
    expect(res.body.message).toBe(RESET_SENT_MESSAGE);
    await new Promise((r) => setTimeout(r, 100));
    expect(sent).toHaveLength(0);
  });

  it("never emails a walk-in's stand-in address, and checks the email", async () => {
    await User.create({ name: "Walk In", email: "till-2348031112233@no-email.invalid", password: "x".repeat(20), phone: "2348031112233" });
    await request(app).post("/api/auth/forgot-password").send({ email: "till-2348031112233@no-email.invalid" }).expect(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(sent).toHaveLength(0);
    await request(app).post("/api/auth/forgot-password").send({ email: "not-an-email" }).expect(400);
  });

  it("expires after an hour", async () => {
    await User.create({ name: "Ada", email: "ada@example.com", password: "oldpassword1" });
    await request(app).post("/api/auth/forgot-password").send({ email: "ada@example.com" }).expect(200);
    const token = tokenFrom(await waitForEmail());
    await User.updateOne({ email: "ada@example.com" }, { inviteExpiresAt: new Date(Date.now() - 1000) });
    expect((await request(app).post("/api/auth/set-password").send({ token, password: "newpassword1" })).status).toBe(400);
  });
});
