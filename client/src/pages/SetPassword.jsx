import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import API_URL from "../config";
import "./AuthFullscreen.css";
import SEO from "../components/SEO";
import GraciaLogo from "../components/GraciaLogo";

// A customer signed up at the store chooses their password from the welcome
// email (/set-password?token=…), then signs in to see their points.
// Staff have their own page in the admin app (/admin/set-password).
export default function SetPassword() {
  const [params] = useSearchParams();
  const [token] = useState(() => params.get("token") || "");
  // From "Forgot password" rather than the welcome email.
  const isReset = params.get("reset") === "1";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneEmail, setDoneEmail] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/set-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 400) {
        throw new Error(isReset
          ? "This link has expired or was already used. Ask for a new one from Forgot password."
          : "This link has expired or was already used. Ask at the store and we'll send you a new one.");
      }
      if (!res.ok) throw new Error(data.message || "Couldn't set your password. Please try again.");
      setDoneEmail(data.email || "");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page" role="main">
      <SEO title="Choose your password" description="Set the password for your Gracia Fab account." />
      <div className="auth-shell">
        <Link to="/" className="auth-logo-link" title="Return to Gracia Fab home">
          <GraciaLogo size="lg" variant="editorial" />
        </Link>

        <h1 className="auth-heading">{doneEmail ? "You're all set" : isReset ? "Choose a new password" : "Choose your password"}</h1>
        <p className="auth-subheading">
          {doneEmail
            ? "Sign in to see your loyalty points and shop online."
            : isReset
              ? "For your Gracia Fab account."
              : "For the account you made at our store."}
        </p>

        {doneEmail ? (
          <div className="auth-form">
            <p className="auth-toggle" role="status">
              Your password is set for <strong>{doneEmail}</strong>. When you sign in we'll also email you a 6-digit code.
            </p>
            <Link to="/login" className="auth-submit btn-primary-action" style={{ display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>
              Sign in
            </Link>
          </div>
        ) : !token ? (
          <div className="auth-error" role="alert">
            ⚠️ This link is incomplete. Open the link from your welcome email again, or ask at the store for a new one.
          </div>
        ) : (
          <form className="auth-form" onSubmit={submit}>
            {error && <div className="auth-error" role="alert">⚠️ {error}</div>}
            <div className="form-group">
              <label htmlFor="new-password">New password</label>
              <input id="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
            </div>
            <div className="form-group">
              <label htmlFor="confirm-password">Type it again</label>
              <input id="confirm-password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={8} required />
            </div>
            <button type="submit" className="auth-submit btn-primary-action" disabled={busy}>
              {busy ? "Saving..." : "Set my password"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
