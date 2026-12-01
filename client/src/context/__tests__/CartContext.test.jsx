import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { CartProvider } from "../CartContext";
import { useCart } from "../../hooks/useCart";

function wrapper({ children }) {
  return <CartProvider>{children}</CartProvider>;
}

const product = { _id: "p1", name: "Serum", price: 5000 };
const product2 = { _id: "p2", name: "Cream", price: 3000 };

describe("CartContext", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("adds a new product to the cart with quantity 1", () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addToCart(product);
    });

    expect(result.current.cartItems).toHaveLength(1);
    expect(result.current.cartItems[0]).toMatchObject({
      _id: "p1",
      quantity: 1,
    });
    expect(result.current.cartCount).toBe(1);
    expect(result.current.cartTotal).toBe(5000);
  });

  it("increments quantity when adding the same product again", () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addToCart(product);
      result.current.addToCart(product);
    });

    expect(result.current.cartItems).toHaveLength(1);
    expect(result.current.cartItems[0].quantity).toBe(2);
    expect(result.current.cartTotal).toBe(10000);
  });

  it("adds a product with explicit quantity", () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addToCart(product, 3);
    });

    expect(result.current.cartItems).toHaveLength(1);
    expect(result.current.cartItems[0].quantity).toBe(3);
    expect(result.current.cartTotal).toBe(15000);
  });

  it("removes a product from the cart", () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addToCart(product);
      result.current.addToCart(product2);
      result.current.removeFromCart("p1");
    });

    expect(result.current.cartItems).toHaveLength(1);
    expect(result.current.cartItems[0]._id).toBe("p2");
  });

  it("updateQuantity removes the item when quantity drops below 1", () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addToCart(product);
      result.current.updateQuantity("p1", 0);
    });

    expect(result.current.cartItems).toHaveLength(0);
  });

  it("clearCart empties the cart and localStorage", () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addToCart(product);
      result.current.clearCart();
    });

    expect(result.current.cartItems).toHaveLength(0);
    // clearCart() removes the key, but the cartItems-sync effect immediately
    // re-persists the now-empty array — assert on the parsed value.
    expect(JSON.parse(localStorage.getItem("cart"))).toEqual([]);
  });
});

describe("CartContext with colours", () => {
  beforeEach(() => localStorage.clear());
  const wig = { _id: "w1", name: "Wig", price: 60000, image: "/wig.jpg", variants: [{ _id: "c1", name: "Black", stock: 3 }, { _id: "c2", name: "Brown", stock: 3, price: 65000, image: "/brown.jpg" }] };

  it("needs a colour, and keeps each colour on its own line at its own price", () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    let added;
    act(() => { added = result.current.addToCart(wig); });
    expect(added).toBe(false);
    expect(result.current.cartItems).toHaveLength(0);

    act(() => {
      result.current.addToCart(wig, 1, wig.variants[0]);
      result.current.addToCart(wig, 2, wig.variants[1]);
    });
    expect(result.current.cartItems.map((i) => [i.variantName, i.quantity, i.price])).toEqual([["Black", 1, 60000], ["Brown", 2, 65000]]);
    expect(result.current.cartItems[1].image).toBe("/brown.jpg");
    expect(result.current.cartTotal).toBe(190000);

    act(() => result.current.removeFromCart("w1:c1"));
    expect(result.current.cartItems.map((i) => i.variantName)).toEqual(["Brown"]);
  });
});
