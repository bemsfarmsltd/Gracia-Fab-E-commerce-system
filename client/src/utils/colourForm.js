// Product form rows for colours (AdminColourEditor) and the request the
// server expects (validators/adminValidators.js, services/variants.js).

export const blankColour = () => ({ key: `new-${Math.random().toString(36).slice(2)}`, name: "", swatch: "", image: "", price: "" });

// The product's colours as form rows.
export const coloursToForm = (variants = []) =>
  variants.map((v) => ({
    key: v._id,
    _id: v._id,
    name: v.name || "",
    swatch: v.swatch || "",
    image: v.image || "",
    price: v.price ?? "",
    stock: v.stock ?? 0,
    sku: v.sku || "",
  }));

// Form rows as the server expects them.
export const coloursToRequest = (rows) =>
  rows.map((r) => ({
    ...(r._id ? { _id: r._id } : {}),
    name: r.name.trim(),
    swatch: r.swatch || "",
    image: r.image.trim(),
    price: r.price === "" || r.price === null ? null : Number(r.price),
  }));

// The first problem with the rows, or "".
export function colourProblem(rows) {
  const seen = new Set();
  for (const [i, r] of rows.entries()) {
    const name = r.name.trim();
    if (!name) return `Give colour ${i + 1} a name`;
    if (seen.has(name.toLowerCase())) return `"${name}" is listed twice`;
    seen.add(name.toLowerCase());
    if (r.price !== "" && r.price !== null && !(Number(r.price) >= 0)) return `Check the price for ${name}`;
  }
  return "";
}
