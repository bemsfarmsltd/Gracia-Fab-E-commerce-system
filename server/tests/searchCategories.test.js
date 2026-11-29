import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

// The AI is mocked: `aiReply` is what it "answers" (or an Error), and the
// prompts it was sent are kept.
let aiReply = new Error("AI down");
const prompts = [];
vi.mock("groq-sdk", () => ({
  default: class {
    chat = {
      completions: {
        create: async ({ messages }) => {
          prompts.push(messages.map((m) => m.content).join("\n"));
          if (aiReply instanceof Error) throw aiReply;
          return { choices: [{ message: { content: JSON.stringify(aiReply) } }] };
        },
      },
    };
  },
}));

const { default: app } = await import("../app.js");
const { default: Product } = await import("../models/Product.js");
const { default: Category } = await import("../models/Category.js");
const { buildCategoryMatcher, phrasesFromName } = await import("../services/categoryMatch.js");
const { categoryTree } = await import("../services/categories.js");

let mongod;
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

const base = { description: "x", image: "https://res.cloudinary.com/dyzkjerez/image/upload/v1/p.jpg", brand: "Test", price: 5000, stock: 5 };
beforeEach(async () => {
  delete process.env.GROQ_API_KEY;
  aiReply = new Error("AI down");
  prompts.length = 0;
  await Promise.all([Product.deleteMany({}), Category.deleteMany({})]);
  await Product.create([
    { ...base, name: "Rose Oud Eau de Parfum", category: "fragrance", subcategory: "perfumes" },
    { ...base, name: "Dudu Osun", category: "bodycare", subcategory: "bar-soaps", tags: ["black soap"] },
    { ...base, name: "Glow Serum", category: "skincare", subcategory: "serums" },
    { ...base, name: "Silky Relaxer Kit", category: "haircare", subcategory: "hair-relaxers" },
    { ...base, name: "Cocoa Butter Lotion", category: "skincare" }, // not sorted yet
  ]);
});

describe("matching departments and categories in what shoppers type", () => {
  it("finds the owner's categories by name, plural or singular, and everyday words", async () => {
    const m = buildCategoryMatcher(await categoryTree());
    expect(m.match("perfume for my mum")).toEqual({ departments: ["fragrance"], subcategories: ["perfumes"] });
    expect(m.match("Black soap please").subcategories).toEqual(["bar-soaps"]);
    expect(m.match("a relaxer for 4c hair").subcategories).toContain("hair-relaxers");
    expect(m.match("body wash").subcategories).toEqual(["body-wash-shower-gel"]);
    expect(m.match("roll on").subcategories).toEqual(["deodorants-roll-ons"]);
    // "cream" alone is too vague to mean one category.
    expect(m.match("cream").subcategories).toEqual([]);
    expect(m.match("nothing here")).toEqual({ departments: [], subcategories: [] });
  });

  it("picks up a category the owner adds, by its name", async () => {
    await categoryTree(); // starter list
    await Category.create({ name: "Lip glosses", slug: "lip-glosses", parent: "skincare" });
    const m = buildCategoryMatcher(await categoryTree());
    expect(m.match("pink lip gloss").subcategories).toEqual(["lip-glosses"]);
    // Vague single words ("styling", "gels") are left out of a name's phrases.
    expect(phrasesFromName("Styling (gels, edge control)")).toEqual(["edge control"]);
  });
});

describe("search", () => {
  it("puts products in the asked-for category first, without the AI", async () => {
    const res = await request(app).post("/api/search").send({ query: "perfume" }).expect(200);
    expect(res.body.parsedFilters).toMatchObject({ categories: ["fragrance"], subcategories: ["perfumes"] });
    expect(res.body.results[0].name).toBe("Rose Oud Eau de Parfum");

    const soap = await request(app).post("/api/search").send({ query: "black soap" }).expect(200);
    expect(soap.body.results[0].name).toBe("Dudu Osun");
  });

  it("tells the AI the owner's list and ignores categories it makes up", async () => {
    process.env.GROQ_API_KEY = "test";
    aiReply = { keywords: "gift", categories: ["fragrance", "toys"], subcategories: ["perfumes", "made-up"] };
    const res = await request(app).post("/api/search").send({ query: "a nice gift for her" }).expect(200);
    expect(prompts[0]).toContain("fragrance (Fragrance): perfumes (Perfumes)");
    expect(prompts[0]).toContain("bodycare (Body care)");
    expect(res.body.parsedFilters.categories).toEqual(["fragrance"]);
    expect(res.body.parsedFilters.subcategories).toEqual(["perfumes"]);
    expect(res.body.results[0].name).toBe("Rose Oud Eau de Parfum");
  });

  it("suggests category names, not codes", async () => {
    const res = await request(app).get("/api/search/suggestions?q=perf").expect(200);
    expect(res.body).toContain("Perfumes");
    const body = await request(app).get("/api/search/suggestions?q=dudu").expect(200);
    expect(body.body).toContain("Body care");
    expect(body.body).not.toContain("bodycare");
  });
});

describe("AI Advisor", () => {
  it("matches the departments asked for, including the new ones, and names them in reasons", async () => {
    const res = await request(app).post("/api/recommend").send({ lookingFor: "skincare bodycare", skinType: "Dry Skin" }).expect(200);
    expect(res.body.source).toBe("rule-based");
    const names = res.body.recommendations.map((r) => r.product.name);
    expect(names).toContain("Dudu Osun"); // Body care counts for a skin goal
    expect(names).not.toContain("Silky Relaxer Kit");
    const soap = res.body.recommendations.find((r) => r.product.name === "Dudu Osun");
    expect(soap.reason).toBe("From our Bar soaps range, and a match for what you told us.");

    const scent = await request(app).post("/api/recommend").send({ lookingFor: "perfume" }).expect(200);
    expect(scent.body.recommendations[0].product.name).toBe("Rose Oud Eau de Parfum");
  });

  it("describes the shop's departments to the AI", async () => {
    process.env.GROQ_API_KEY = "test";
    await request(app).post("/api/recommend").send({ lookingFor: "skincare" }).expect(200);
    expect(prompts[0]).toMatch(/departments are: Skincare, Body care, Haircare, Fragrance, Wigs, Bridal/);
    expect(prompts[0]).toContain('"department": "Body care"');
    expect(prompts[0]).toContain('"category": "Bar soaps"');
  });
});
