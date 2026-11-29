import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import BottomNav from "../BottomNav";
import { AuthContext } from "../../hooks/useAuth";
import { bottomNavHidden } from "../../utils/bottomNav";

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
const renderAt = (path, user = null, logout = vi.fn()) =>
  render(
    <AuthContext.Provider value={{ user, loading: false, logout }}>
      <MemoryRouter initialEntries={[path]}>
        <BottomNav />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );

describe("phone bottom bar", () => {
  it("has Home, Shop, Vanity and Account, with the current page marked", () => {
    renderAt("/products");
    const bar = screen.getByRole("navigation", { name: "Main" });
    expect(within(bar).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(bar).getByRole("link", { name: "Shop" })).toHaveAttribute("aria-current", "page");
    expect(within(bar).getByRole("link", { name: "Vanity" })).toHaveAttribute("href", "/my-vanity");
    expect(within(bar).getByRole("button", { name: "Account" })).toHaveAttribute("aria-expanded", "false");
    expect(document.documentElement.classList.contains("has-bottom-nav")).toBe(true);
  });

  it("Account slides up a panel; signed out it offers sign in and the extra links", () => {
    renderAt("/");
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    const sheet = screen.getByRole("dialog", { name: "Your account" });
    expect(within(sheet).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(within(sheet).getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/register");
    expect(within(sheet).getByRole("link", { name: "Beauty Advisor" })).toHaveAttribute("href", "/recommend");
    // Closes from the backdrop or Escape.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    fireEvent.click(screen.getByRole("button", { name: "Close account menu" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("signed in, the panel has the account pages, admin for the owner, and sign out", () => {
    const logout = vi.fn();
    renderAt("/", { name: "Grace Obi", isAdmin: true }, logout);
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    const sheet = screen.getByRole("dialog", { name: "Hi, Grace" });
    for (const [name, href] of [["My Account", "/dashboard"], ["My Orders", "/my-orders"], ["Wishlist", "/wishlist"], ["Admin portal", "/admin"]]) {
      expect(within(sheet).getByRole("link", { name })).toHaveAttribute("href", href);
    }
    fireEvent.click(within(sheet).getByRole("link", { name: "My Orders" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/my-orders");
    expect(screen.queryByRole("dialog")).toBeNull(); // closes on navigating

    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalled();
    expect(screen.getByTestId("where")).toHaveTextContent("/login");
  });

  it("stays out of the way on sign-in, checkout and admin pages", () => {
    for (const p of ["/login", "/register", "/checkout", "/forgot-password", "/set-password", "/admin/orders"]) expect(bottomNavHidden(p)).toBe(true);
    for (const p of ["/", "/products", "/products/abc", "/my-vanity", "/dashboard", "/recommend"]) expect(bottomNavHidden(p)).toBe(false);
    renderAt("/checkout");
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(document.documentElement.classList.contains("has-bottom-nav")).toBe(false);
  });
});
