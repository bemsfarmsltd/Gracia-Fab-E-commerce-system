import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import SetPassword from "../SetPassword";

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: async () => body });
const renderAt = (search) =>
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[`/set-password${search}`]}>
        <Routes>
          <Route path="/set-password" element={<SetPassword />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  );

afterEach(() => vi.restoreAllMocks());

describe("customer set-password page", () => {
  it("sets the password from the welcome link and offers sign-in", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => json(200, { email: "bisi@example.com" }));
    renderAt("?token=abc123");
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "newpassword1" } });
    fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: "newpassword1" } });
    fireEvent.click(screen.getByRole("button", { name: "Set my password" }));

    expect(await screen.findByText("You're all set")).toBeInTheDocument();
    expect(screen.getByText("bisi@example.com")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({ token: "abc123", password: "newpassword1" });
  });

  it("checks the two passwords match, and explains an expired link", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json(400, { message: "This link has expired or was already used. Ask the owner to send a new one." }));
    renderAt("?token=abc123");
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "newpassword1" } });
    fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: "different1" } });
    fireEvent.click(screen.getByRole("button", { name: "Set my password" }));
    expect(await screen.findByText(/don't match/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: "newpassword1" } });
    fireEvent.click(screen.getByRole("button", { name: "Set my password" }));
    // A customer is told to ask at the store, not "the owner".
    expect(await screen.findByText(/Ask at the store/)).toBeInTheDocument();
  });

  it("says so when the link has no token", () => {
    renderAt("");
    expect(screen.getByRole("alert")).toHaveTextContent(/link is incomplete/);
  });
});
