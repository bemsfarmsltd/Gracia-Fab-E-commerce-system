import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import AdminTill from "../AdminTill";
import { whatsappNumber, receiptText, receiptWhatsAppUrl } from "../../../utils/receipt";

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: async () => body });
const PRODUCTS = [
  { _id: "p1", name: "Shea Body Butter", brand: "Gracia", price: 7500, stock: 2 },
  { _id: "p2", name: "Hair Oil", price: 4000, stock: 0 },
];
const OPTIONS = { paymentMethods: [{ id: "cash", label: "Cash" }, { id: "transfer", label: "Bank transfer" }, { id: "card", label: "POS card" }], canDiscount: false, canVoid: false };
const SALE = {
  _id: "s1", numberLabel: "S-000007", createdAt: "2026-11-27T10:30:00.000Z", status: "completed",
  items: [{ product: "p1", name: "Shea Body Butter", unitPrice: 7500, quantity: 2, lineTotal: 15000 }],
  subtotal: 15000, discount: 0, total: 15000, paymentMethod: "cash", amountTendered: 20000, change: 5000,
  soldByName: "Chioma", customerName: "Ada", customerPhone: "0803 000 0000",
};

function mockApi({ onSale } = {}) {
  const posted = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((url, opts = {}) => {
    if (url.includes("/api/admin/sales/options")) return json(200, OPTIONS);
    if (url.includes("/api/admin/sales/summary")) return json(200, { byMethod: [], sales: 0, total: 0, units: 0 });
    if (url.includes("/api/admin/sales/customers") && opts.method === "POST") {
      const body = JSON.parse(opts.body);
      signups.push(body);
      if (body.phone === "123") return json(400, { message: "Enter a Nigerian mobile number, like 0803 111 2233" });
      return json(201, { status: "created", welcomeSent: Boolean(body.email), customer: { _id: "u9", name: body.name, email: body.email || null, phone: body.phone, points: 0 } });
    }
    if (url.includes("/api/admin/sales/customers")) {
      return json(200, url.includes("ngo") ? [{ _id: "u1", name: "Ngozi Okafor", email: "ngozi@example.com", phone: "0803 111 2233", points: 40, tier: "bronze" }] : []);
    }
    if (url.includes("/api/admin/sales") && opts.method === "POST") {
      posted.push(JSON.parse(opts.body));
      return onSale ? onSale() : json(201, SALE);
    }
    if (url.includes("/api/admin/sales")) return json(200, { items: [] });
    if (url.includes("/api/admin/products")) return json(200, PRODUCTS);
    return json(404, {});
  });
  return posted;
}

let signups = [];
afterEach(() => { vi.restoreAllMocks(); signups = []; });

describe("till", () => {
  it("sells within stock, works out change, sends the sale and shows the receipt", async () => {
    const posted = mockApi();
    const setAdminNotice = vi.fn();
    const setAdminError = vi.fn();
    render(<AdminTill setAdminError={setAdminError} setAdminNotice={setAdminNotice} />);

    const shea = await screen.findByRole("button", { name: /Shea Body Butter/ });
    expect(screen.getByRole("button", { name: /Hair Oil/ })).toBeDisabled(); // out of stock
    fireEvent.click(shea);
    fireEvent.click(shea);
    fireEvent.click(shea); // only 2 in stock
    expect(setAdminError).toHaveBeenLastCalledWith('Only 2 of "Shea Body Butter" in stock.');
    expect(screen.getByRole("button", { name: "One more Shea Body Butter" })).toBeDisabled();

    const complete = screen.getByRole("button", { name: /Complete sale · ₦15,000/ });
    expect(complete).toBeDisabled(); // no payment method yet
    fireEvent.click(screen.getByRole("radio", { name: "Cash" }));
    fireEvent.change(screen.getByLabelText(/Cash given/), { target: { value: "10000" } });
    expect(screen.getByText("Not enough")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Cash given/), { target: { value: "20000" } });
    expect(screen.getByText("₦5,000")).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Customer details/));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0803 000 0000" } });
    fireEvent.click(complete);

    const receipt = await screen.findByLabelText("Receipt S-000007");
    expect(posted[0]).toEqual({
      items: [{ productId: "p1", quantity: 2 }], paymentMethod: "cash", amountTendered: 20000, customerName: "Ada", customerPhone: "0803 000 0000",
    });
    expect(within(receipt).getByText("Served by Chioma", { exact: false })).toBeInTheDocument();
    expect(within(receipt).getByRole("link", { name: "Send on WhatsApp" }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/2348030000000\?text=/);
    expect(within(receipt).queryByRole("button", { name: "Void sale" })).toBeNull(); // staff can't void
    expect(setAdminNotice).toHaveBeenCalledWith("Sale S-000007 done: ₦15,000, give ₦5,000 change.");
  });

  it("finds a loyalty customer, sends them with the sale and shows the points on the receipt", async () => {
    const posted = mockApi({
      onSale: () => json(201, { ...SALE, customerName: "Ngozi Okafor", customerPhone: "0803 111 2233", paymentMethod: "transfer", change: undefined, pointsAwarded: 150, customerPoints: 190 }),
    });
    const setAdminNotice = vi.fn();
    render(<AdminTill setAdminError={vi.fn()} setAdminNotice={setAdminNotice} />);
    const shea = await screen.findByRole("button", { name: /Shea Body Butter/ });
    fireEvent.click(shea);
    fireEvent.click(shea);

    fireEvent.change(screen.getByLabelText(/Loyalty customer/), { target: { value: "nobody" } });
    expect(await screen.findByText(/No customer account found/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Loyalty customer/), { target: { value: "ngo" } });
    fireEvent.click(await screen.findByRole("button", { name: /Ngozi Okafor/ }));
    // ₦15,000 earns 150 points.
    expect(screen.getByText("40 points now · this sale earns 150")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Bank transfer" }));
    fireEvent.click(screen.getByRole("button", { name: /Complete sale/ }));
    const receipt = await screen.findByLabelText("Receipt S-000007");
    // Their name and phone fill the receipt fields too.
    expect(posted[0]).toMatchObject({ customerId: "u1", customerName: "Ngozi Okafor", customerPhone: "0803 111 2233" });
    expect(within(receipt).getByText("+150")).toBeInTheDocument();
    expect(within(receipt).getByText("190")).toBeInTheDocument();
    expect(setAdminNotice).toHaveBeenCalledWith(expect.stringContaining("Ngozi Okafor earned 150 points."));
    // The next sale starts with no customer picked.
    expect(screen.getByLabelText(/Loyalty customer/)).toHaveValue("");
  });

  it("signs up a walk-in customer from the search and sells to them with points", async () => {
    const posted = mockApi();
    render(<AdminTill setAdminError={vi.fn()} setAdminNotice={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Shea Body Butter/ }));

    // Typed a phone that isn't found: the form starts with it.
    fireEvent.change(screen.getByLabelText(/Loyalty customer/), { target: { value: "0809 123 4567" } });
    expect(await screen.findByText("No customer account found.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ New customer" }));
    const form = screen.getByRole("form", { name: "Sign up a new customer" });
    expect(within(form).getByLabelText("Phone")).toHaveValue("0809 123 4567");

    // The server's reason shows if the number is wrong.
    fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Amaka Eze" } });
    fireEvent.change(within(form).getByLabelText("Phone"), { target: { value: "123" } });
    fireEvent.click(within(form).getByRole("button", { name: "Sign up" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("Enter a Nigerian mobile number");

    fireEvent.change(within(form).getByLabelText("Phone"), { target: { value: "0809 123 4567" } });
    fireEvent.change(within(form).getByLabelText(/Email/), { target: { value: "amaka@example.com" } });
    fireEvent.click(within(form).getByRole("button", { name: "Sign up" }));
    expect(await screen.findByText(/Amaka Eze is signed up and earns points from this sale. We've emailed them a link/)).toBeInTheDocument();
    expect(signups.at(-1)).toEqual({ name: "Amaka Eze", phone: "0809 123 4567", email: "amaka@example.com" });
    expect(screen.getByText(/0 points now · this sale earns 75/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "POS card" }));
    fireEvent.click(screen.getByRole("button", { name: /Complete sale/ }));
    await screen.findByLabelText("Receipt S-000007");
    expect(posted.at(-1)).toMatchObject({ customerId: "u9", customerName: "Amaka Eze", customerPhone: "0809 123 4567" });
  });

  it("offers no points to spend until the customer has 100", async () => {
    mockApi();
    render(<AdminTill setAdminError={vi.fn()} setAdminNotice={vi.fn()} />);
    const shea = await screen.findByRole("button", { name: /Shea Body Butter/ });
    fireEvent.click(shea);
    fireEvent.click(shea);
    // No points to spend until a customer with 100+ is picked.
    expect(screen.queryByLabelText(/points$/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Loyalty customer/), { target: { value: "ngo" } });
    fireEvent.click(await screen.findByRole("button", { name: /Ngozi Okafor/ }));
    // Ngozi has 40 points: below 100, nothing to spend.
    expect(screen.queryByLabelText(/Use Ngozi Okafor.s points/)).toBeNull();
  });

  it("spends points for a customer who has enough", async () => {
    const posted = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((url, opts = {}) => {
      if (url.includes("/api/admin/sales/options")) return json(200, OPTIONS);
      if (url.includes("/api/admin/sales/summary")) return json(200, { byMethod: [], sales: 0, total: 0, units: 0 });
      if (url.includes("/api/admin/sales/customers")) return json(200, [{ _id: "u2", name: "Bisi Ade", email: null, phone: "0809 000 0000", points: 250, tier: "bronze" }]);
      if (url.includes("/api/admin/sales") && opts.method === "POST") {
        posted.push(JSON.parse(opts.body));
        return json(201, { ...SALE, paymentMethod: "card", change: undefined, customerName: "Bisi Ade", subtotal: 15000, total: 14000, pointsRedeemed: 200, pointsDiscount: 1000, pointsAwarded: 140, customerPoints: 190 });
      }
      if (url.includes("/api/admin/sales")) return json(200, { items: [] });
      if (url.includes("/api/admin/products")) return json(200, PRODUCTS);
      return json(404, {});
    });
    render(<AdminTill setAdminError={vi.fn()} setAdminNotice={vi.fn()} />);
    const shea = await screen.findByRole("button", { name: /Shea Body Butter/ });
    fireEvent.click(shea);
    fireEvent.click(shea);
    fireEvent.change(screen.getByLabelText(/Loyalty customer/), { target: { value: "bisi" } });
    fireEvent.click(await screen.findByRole("button", { name: /Bisi Ade/ }));

    const select = screen.getByLabelText(/Use Bisi Ade.s points/);
    expect([...select.options].map((o) => o.value)).toEqual(["0", "100", "200"]);
    fireEvent.change(select, { target: { value: "200" } });
    expect(screen.getByText("Points (200)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Complete sale · ₦14,000/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "POS card" }));
    fireEvent.click(screen.getByRole("button", { name: /Complete sale/ }));
    const receipt = await screen.findByLabelText("Receipt S-000007");
    expect(posted.at(-1)).toMatchObject({ customerId: "u2", pointsToRedeem: 200 });
    expect(within(receipt).getByText("Points spent (200)")).toBeInTheDocument();
    expect(within(receipt).getByText("−₦1,000")).toBeInTheDocument();
    expect(receiptText({ ...SALE, subtotal: 15000, total: 14000, pointsRedeemed: 200, pointsDiscount: 1000 })).toContain("Points spent (200): −₦1,000");
  });

  it("starts the sign-up form with a typed name", async () => {
    mockApi();
    render(<AdminTill setAdminError={vi.fn()} setAdminNotice={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText(/Loyalty customer/), { target: { value: "Chiamaka" } });
    fireEvent.click(screen.getByRole("button", { name: "+ New customer" }));
    const form = screen.getByRole("form", { name: "Sign up a new customer" });
    expect(within(form).getByLabelText("Name")).toHaveValue("Chiamaka");
    expect(within(form).getByLabelText("Phone")).toHaveValue("");
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText(/Loyalty customer/)).toBeInTheDocument();
  });

  it("shows the server's reason when the last item just sold online", async () => {
    mockApi({ onSale: () => json(409, { message: 'Only 0 of "Shea Body Butter" left. It may have just sold online.' }) });
    const setAdminError = vi.fn();
    render(<AdminTill setAdminError={setAdminError} setAdminNotice={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Shea Body Butter/ }));
    fireEvent.click(screen.getByRole("radio", { name: "POS card" }));
    fireEvent.click(screen.getByRole("button", { name: /Complete sale/ }));
    await waitFor(() => expect(setAdminError).toHaveBeenCalledWith('Only 0 of "Shea Body Butter" left. It may have just sold online.'));
    // The sale stays on screen so it can be fixed.
    expect(screen.getByText("This sale")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "One less Shea Body Butter" })).toBeInTheDocument();
  });
});

describe("receipts", () => {
  it("turns Nigerian numbers into WhatsApp numbers", () => {
    expect(whatsappNumber("0803 744 7068")).toBe("2348037447068");
    expect(whatsappNumber("+234 803 744 7068")).toBe("2348037447068");
    expect(whatsappNumber("12345")).toBeNull();
    expect(receiptWhatsAppUrl({ ...SALE, customerPhone: "" })).toBeNull();
  });

  it("writes a plain receipt with totals, payment and change", () => {
    const text = receiptText(SALE);
    expect(text).toContain("Gracia Fab: receipt S-000007");
    expect(text).toContain("2 × Shea Body Butter: ₦15,000");
    expect(text).toContain("Total: ₦15,000");
    expect(text).toContain("Paid by Cash");
    expect(text).toContain("Change: ₦5,000");
    expect(text).not.toContain("Loyalty");
    const withPoints = receiptText({ ...SALE, pointsAwarded: 150, customerPoints: 190 });
    expect(withPoints).toContain("Loyalty points earned: +150");
    expect(withPoints).toContain("Your points balance: 190");
  });
});
