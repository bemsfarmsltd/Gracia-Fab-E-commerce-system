import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import Checkout from "../Checkout";
import { AuthContext } from "../../hooks/useAuth";
import { CartContext } from "../../hooks/useCart";

const mockUser = { _id: "u1", name: "Jane Doe", email: "jane@example.com" };
const cartItem = {
  _id: "p1",
  name: "Serum",
  image: "https://example.com/serum.jpg",
  price: 5000,
  quantity: 1,
};

function renderCheckout({ cartItems = [cartItem], cartTotal = 5000 } = {}) {
  return render(
    <HelmetProvider>
      <MemoryRouter>
        <AuthContext.Provider value={{ user: mockUser, loading: false }}>
          <CartContext.Provider
            value={{ cartItems, cartTotal, clearCart: vi.fn() }}
          >
            <Checkout />
          </CartContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    </HelmetProvider>,
  );
}

describe("Checkout", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a validation error when required delivery fields are missing", async () => {
    renderCheckout();

    fireEvent.click(screen.getByRole("button", { name: /continue to payment/i }));

    expect(
      await screen.findByText(/please fill in all delivery details/i),
    ).toBeInTheDocument();
  });

  it("creates the order and moves to the payment step on valid submit", async () => {
    window.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ _id: "order1" }),
    });

    renderCheckout();

    fireEvent.change(screen.getByPlaceholderText(/08012345678/i), {
      target: { value: "08012345678" },
    });
    fireEvent.change(screen.getByPlaceholderText(/house number/i), {
      target: { value: "1 Main St" },
    });
    fireEvent.change(screen.getByPlaceholderText(/e.g. umuahia/i), {
      target: { value: "Lagos" },
    });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "Lagos" },
    });

    fireEvent.click(screen.getByRole("button", { name: /continue to payment/i }));

    expect(
      await screen.findByRole("heading", { name: /complete payment/i }),
    ).toBeInTheDocument();
    expect(window.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/orders"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("opens Monnify with the server's reference and total, then verifies", async () => {
    const initialize = vi.fn();
    window.MonnifySDK = { initialize };
    // The product's price changed since it was added to the cart: the cart
    // says ₦5,000 but the server prices it at ₦6,000 from the database.
    window.fetch = vi.fn(async (url) => ({
      ok: true,
      json: async () =>
        url.endsWith("/pay/init")
          ? {
              reference: "GF-order1-1",
              amount: 8500,
              currency: "NGN",
              customerName: "Jane Doe",
              customerEmail: "jane@example.com",
              apiKey: "MK_TEST_dummy",
              contractCode: "1234567890",
              isTestMode: true,
            }
          : url.endsWith("/pay")
            ? { _id: "order1", isPaid: true }
            : {
                _id: "order1",
                itemsPrice: 6000,
                deliveryPrice: 2500,
                totalPrice: 8500,
              },
    }));

    renderCheckout();

    fireEvent.change(screen.getByPlaceholderText(/08012345678/i), {
      target: { value: "08012345678" },
    });
    fireEvent.change(screen.getByPlaceholderText(/house number/i), {
      target: { value: "1 Main St" },
    });
    fireEvent.change(screen.getByPlaceholderText(/e.g. umuahia/i), {
      target: { value: "Lagos" },
    });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "Lagos" },
    });
    fireEvent.click(screen.getByRole("button", { name: /continue to payment/i }));

    fireEvent.click(await screen.findByRole("button", { name: /pay now/i }));

    await waitFor(() => expect(initialize).toHaveBeenCalled());
    const options = initialize.mock.calls[0][0];
    expect(options).toMatchObject({
      amount: 8500,
      reference: "GF-order1-1",
      apiKey: "MK_TEST_dummy",
      contractCode: "1234567890",
    });

    // Monnify reports completion → the page asks the server to verify.
    options.onComplete({ paymentReference: "GF-order1-1", paymentStatus: "PAID" });
    await waitFor(() =>
      expect(window.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/orders/order1/pay"),
        expect.objectContaining({ method: "PUT" }),
      ),
    );
  });

  it("applies a voucher, shows the discount, and sends the code with the order", async () => {
    window.fetch = vi.fn(async (url, opts = {}) => {
      if (url.endsWith("/api/vouchers/validate")) {
        const { code } = JSON.parse(opts.body);
        return code === "BEAUTY20"
          ? { ok: true, json: async () => ({ code: "BEAUTY20", discount: 1000, discountLabel: "20% OFF" }) }
          : { ok: false, json: async () => ({ message: "That voucher code isn't valid." }) };
      }
      return {
        ok: true,
        json: async () => ({
          _id: "order1",
          itemsPrice: 5000,
          discount: 1000,
          voucher: { code: "BEAUTY20", discount: 1000 },
          deliveryPrice: 2500,
          totalPrice: 6500,
        }),
      };
    });

    renderCheckout();

    // A bad code shows the server's message.
    fireEvent.change(screen.getByLabelText(/voucher code/i), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: /^apply$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't valid/i);

    // A good code shows the discount in the totals.
    fireEvent.change(screen.getByLabelText(/voucher code/i), { target: { value: "beauty20" } });
    fireEvent.click(screen.getByRole("button", { name: /^apply$/i }));
    expect(await screen.findByText(/Discount \(BEAUTY20\)/)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/08012345678/i), { target: { value: "08012345678" } });
    fireEvent.change(screen.getByPlaceholderText(/house number/i), { target: { value: "1 Main St" } });
    fireEvent.change(screen.getByPlaceholderText(/e.g. umuahia/i), { target: { value: "Lagos" } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Lagos" } });
    fireEvent.click(screen.getByRole("button", { name: /continue to payment/i }));

    await screen.findByRole("heading", { name: /complete payment/i });
    const orderCall = window.fetch.mock.calls.find(([u, o]) => u.endsWith("/api/orders") && o?.method === "POST");
    expect(JSON.parse(orderCall[1].body).voucherCode).toBe("BEAUTY20");
    expect(screen.getByText(/Voucher/)).toHaveTextContent(/BEAUTY20 applied/);
  });

  it("lets the customer spend points in blocks of 100 and sends them with the order", async () => {
    window.fetch = vi.fn(async (url, opts = {}) => {
      if (String(url).endsWith("/api/loyalty")) return { ok: true, json: async () => ({ points: 450 }) };
      if (String(url).endsWith("/api/orders") && opts.method === "POST") {
        return { ok: true, json: async () => ({ _id: "order1", itemsPrice: 5000, discount: 0, pointsRedeemed: 400, pointsDiscount: 2000, deliveryPrice: 2500, totalPrice: 5500 }) };
      }
      return { ok: true, json: async () => ({}) };
    });
    renderCheckout();

    const select = await screen.findByLabelText("Use your points");
    // 450 points → up to 400 (whole blocks of 100).
    expect([...select.options].map((o) => o.value)).toEqual(["0", "100", "200", "300", "400"]);
    expect(screen.getByText(/You have 450 points/)).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "400" } });
    expect(screen.getByText("Points (400)")).toBeInTheDocument();
    expect(screen.getAllByText(/5,500/).length).toBeGreaterThan(0); // ₦5,000 − ₦2,000 + ₦2,500

    fireEvent.change(screen.getByPlaceholderText(/08012345678/i), { target: { value: "08012345678" } });
    fireEvent.change(screen.getByPlaceholderText(/house number/i), { target: { value: "1 Main St" } });
    fireEvent.change(screen.getByPlaceholderText(/e.g. umuahia/i), { target: { value: "Umuahia" } });
    const stateSelect = screen.getAllByRole("combobox").find((el) => el.id !== "checkout-points");
    fireEvent.change(stateSelect, { target: { value: "Abia" } });
    fireEvent.click(screen.getByRole("button", { name: /continue to payment/i }));

    await screen.findByRole("heading", { name: /complete payment/i });
    const orderCall = window.fetch.mock.calls.find(([u, o]) => String(u).endsWith("/api/orders") && o?.method === "POST");
    expect(JSON.parse(orderCall[1].body).pointsToRedeem).toBe(400);
    // Locked once the order is saved.
    expect(screen.getByText(/If this order isn't paid within 48 hours/)).toHaveTextContent(/400 points used/);
    expect(screen.queryByLabelText("Use your points")).toBeNull();
  });

  it("explains points below 100 can't be used yet", async () => {
    window.fetch = vi.fn(async (url) => ({ ok: true, json: async () => (String(url).endsWith("/api/loyalty") ? { points: 60 } : {}) }));
    renderCheckout();
    expect(await screen.findByText(/You have 60 points. Once you reach 100/)).toBeInTheDocument();
  });
});
