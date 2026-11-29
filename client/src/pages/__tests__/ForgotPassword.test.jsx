import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import ForgotPassword from "../ForgotPassword";
import SetPassword from "../SetPassword";

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: async () => body });
const renderAt = (path) =>
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/set-password" element={<SetPassword />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  );

afterEach(() => vi.restoreAllMocks());

describe("forgot password", () => {
  it("sends the email and shows the server's same-for-everyone answer", async () => {
    const message = "If an account uses that email, we've sent it a link to choose a new password.";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => json(200, { message }));
    renderAt("/forgot-password");
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: " ada@example.com " } });
    fireEvent.click(screen.getByRole("button", { name: "Send me a link" }));

    expect(await screen.findByRole("status")).toHaveTextContent(message);
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/api\/auth\/forgot-password$/);
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({ email: "ada@example.com" });
  });

  it("says when there have been too many tries", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json(429, {}));
    renderAt("/forgot-password");
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "ada@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send me a link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Too many tries/);
  });

  it("the reset link opens 'Choose a new password' and points back to Forgot password if it's expired", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json(400, { message: "expired" }));
    renderAt("/set-password?token=abc&reset=1");
    expect(screen.getByRole("heading", { name: "Choose a new password" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "newpassword1" } });
    fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: "newpassword1" } });
    fireEvent.click(screen.getByRole("button", { name: "Set my password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Ask for a new one from Forgot password/);
  });
});
