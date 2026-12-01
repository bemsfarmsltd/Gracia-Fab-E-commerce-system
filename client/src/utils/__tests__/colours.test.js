import { describe, it, expect } from "vitest";
import { hasColours, cartKey, firstAvailableColour, colourNames, priceRange, cardPrice } from "../colours";
import { coloursToForm, coloursToRequest, colourProblem, blankColour } from "../colourForm";
import { findByCode, findProductByCode, codeCandidates } from "../barcode";
import { stockRows, buildInventoryCsv, readInventoryCsv } from "../inventoryCsv";

const wig = {
  _id: "w1",
  name: "Body Wave Wig",
  category: "wigs",
  price: 60000,
  sku: "GF-000012",
  barcode: "GF-000012",
  stock: 5,
  variants: [
    { _id: "c1", name: "Black", stock: 0, sku: "GF-000012-1", barcode: "GF-000012-1" },
    { _id: "c2", name: "Brown", stock: 2, sku: "GF-000012-2", barcode: "GF-000012-2", price: 65000 },
    { _id: "c3", name: "Blonde", stock: 3, sku: "GF-000012-3", barcode: "4006381333931" },
  ],
};
const serum = { _id: "s1", name: "Serum", category: "skincare", price: 5000, sku: "GF-000001", barcode: "GF-000001", stock: 4 };
const fmt = (n) => `₦${n.toLocaleString()}`;

describe("product colours", () => {
  it("knows which products come in colours and the first one in stock", () => {
    expect(hasColours(wig)).toBe(true);
    expect(hasColours(serum)).toBe(false);
    expect(firstAvailableColour(wig).name).toBe("Brown");
    expect(colourNames(wig)).toBe("Black, Brown and Blonde");
  });

  it("keys bag lines by product and colour", () => {
    expect(cartKey({ _id: "w1", variantId: "c2" })).toBe("w1:c2");
    expect(cartKey({ _id: "s1" })).toBe("s1");
  });

  it("shows 'from' on cards when colours cost different amounts", () => {
    expect(priceRange(wig)).toEqual({ min: 60000, max: 65000 });
    expect(cardPrice(wig, fmt)).toBe("from ₦60,000");
    expect(cardPrice(serum, fmt)).toBe("₦5,000");
  });
});

describe("colour form rows", () => {
  it("round-trips the product's colours and checks names", () => {
    const rows = coloursToForm(wig.variants);
    expect(coloursToRequest(rows)[1]).toEqual({ _id: "c2", name: "Brown", swatch: "", image: "", price: 65000 });
    expect(coloursToRequest(rows)[0].price).toBeNull();
    expect(colourProblem(rows)).toBe("");
    expect(colourProblem([...rows, { ...blankColour(), name: "brown" }])).toMatch(/twice/);
    expect(colourProblem([blankColour()])).toMatch(/name/);
    expect(coloursToRequest([{ ...blankColour(), name: " Red " }])[0]).not.toHaveProperty("_id");
  });
});

describe("colour codes", () => {
  it("finds a colour by its own code or barcode, written loosely", () => {
    expect(codeCandidates("gf12-2")).toContain("GF-000012-2");
    expect(findByCode([serum, wig], "gf12-2")).toMatchObject({ product: { _id: "w1" }, variant: { name: "Brown" } });
    expect(findByCode([serum, wig], "4006381333931").variant.name).toBe("Blonde");
    expect(findByCode([serum, wig], "GF-000012").variant).toBeNull();
    expect(findProductByCode([serum, wig], "GF-000012-3")._id).toBe("w1");
  });
});

describe("stock sheet with colours", () => {
  it("has a row per colour and sends the colour back", () => {
    const rows = stockRows([serum, wig]);
    expect(rows.map((r) => r.name)).toEqual(["Serum", "Body Wave Wig (Black)", "Body Wave Wig (Brown)", "Body Wave Wig (Blonde)"]);
    const csv = buildInventoryCsv([serum, wig]);
    expect(csv).toContain("w1:c2,Body Wave Wig (Brown),wigs,2");
    const filled = "id,name,category,stock\r\ns1,Serum,skincare,4\r\nw1:c2,Body Wave Wig (Brown),wigs,7\r\n";
    expect(readInventoryCsv(filled, [serum, wig])).toMatchObject({ updates: [{ id: "w1", variantId: "c2", stock: 7 }], unchanged: 1 });
  });
});
