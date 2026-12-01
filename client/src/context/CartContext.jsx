import { useState, useEffect } from "react";
import { CartContext } from "../hooks/useCart";
import { cartKey, needsColour } from "../utils/colours";

export function CartProvider({ children }) {
  const [cartItems, setCartItems] = useState(() => {
    // Load cart from localStorage on startup
    const saved = localStorage.getItem("cart");
    return saved ? JSON.parse(saved) : [];
  });

  // Save cart to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem("cart", JSON.stringify(cartItems));
  }, [cartItems]);

  // Add item to cart (supports optional quantity). For a product that comes
  // in colours, pass the chosen colour: each colour is its own line, with
  // its own price and photo. Returns false (adds nothing) if a colour is
  // needed and wasn't given, so the caller can send them to choose one.
  const addToCart = (product, qty = 1, variant = null) => {
    if (needsColour(product) && !variant) return false;
    const amount = typeof qty === "number" && qty > 0 ? qty : 1;
    const line = variant
      ? {
          ...product,
          variantId: variant._id,
          variantName: variant.name,
          price: variant.price ?? product.price,
          image: variant.image || product.image,
        }
      : product;
    const key = cartKey(line);
    setCartItems((prev) => {
      const exists = prev.find((item) => cartKey(item) === key);
      if (exists) {
        // If already in cart, increase quantity by amount
        return prev.map((item) =>
          cartKey(item) === key ? { ...item, quantity: item.quantity + amount } : item,
        );
      }
      // Add new item with specified quantity
      return [...prev, { ...line, cartKey: key, quantity: amount }];
    });
    return true;
  };

  // Remove a line (its cartKey; older saved carts use the product id).
  const removeFromCart = (key) => {
    setCartItems((prev) => prev.filter((item) => cartKey(item) !== key));
  };

  // Update a line's quantity.
  const updateQuantity = (key, quantity) => {
    if (quantity < 1) return removeFromCart(key);
    setCartItems((prev) =>
      prev.map((item) => (cartKey(item) === key ? { ...item, quantity } : item)),
    );
  };

  // Clear entire cart
  const clearCart = () => {
    setCartItems([]);
    localStorage.removeItem("cart");
  };

  // Total number of items
  const cartCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  // Total price
  const cartTotal = cartItems.reduce(
    (acc, item) => acc + item.price * item.quantity,
    0,
  );

  return (
    <CartContext.Provider
      value={{
        cartItems,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        cartCount,
        cartTotal,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}
