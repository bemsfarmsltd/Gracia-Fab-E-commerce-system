// Products that come in colours (product.variants: a wig in Black, Brown,
// Blonde, …). Each colour has its own stock, and optionally its own price
// and photo. See server/services/variants.js.

export const hasColours = (product) => Array.isArray(product?.variants) && product.variants.length > 0;

// Needs a colour chosen before it can go in the bag.
export const needsColour = hasColours;

// One bag line per product and colour.
export const cartKey = (item) => item?.cartKey || `${item?._id}${item?.variantId ? `:${item.variantId}` : ""}`;

// The colours customers can buy now, and the first of them.
export const coloursInStock = (product) => (product?.variants || []).filter((v) => Number(v.stock) > 0);
export const firstAvailableColour = (product) => coloursInStock(product)[0] || null;

// "Black, Brown and Blonde"
export const colourNames = (product) => {
  const names = (product?.variants || []).map((v) => v.name);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

// A price line for a product with colours that cost different amounts:
// { min, max } (equal when they all cost the same).
export function priceRange(product) {
  const prices = (product?.variants || []).map((v) => v.price ?? product.price);
  if (!prices.length) return { min: product?.price, max: product?.price };
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

// The price to show on a card: "from ₦25,000" when colours cost different
// amounts, otherwise the price.
export function cardPrice(product, format) {
  if (!hasColours(product)) return format(product?.price);
  const { min, max } = priceRange(product);
  return min === max ? format(min) : `from ${format(min)}`;
}
