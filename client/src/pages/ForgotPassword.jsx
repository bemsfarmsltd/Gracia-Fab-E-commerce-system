import { useState } from "react";
import { Link } from "react-router-dom";
import API_URL from "../config";
import "./AuthFullscreen.css";
import SEO from "../components/SEO";
import GraciaLogo from "../components/GraciaLogo";

// "Forgot password": asks for the account's email and sends a one-time link
// to choose a new password (/set-password?token=…&reset=1).
export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) throw new Error("Too many tries. Please wait a few minutes and try again.");
      if (!res.ok) throw new Error(data.errors?.[0]?.message || data.message || "Couldn't send the link. Please try again.");
      setSent(data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page" role="main">
      <SEO title="Forgot your password?" description="Get a link to choose a new password for your Gracia Fab account." />
      <div className="auth-shell">
        <Link to="/" className="auth-logo-link" title="Return to Gracia Fab home">
          <GraciaLogo size="lg" variant="editorial" />
        </Link>

        <h1 className="auth-heading">Forgot your password?</h1>
        <p className="auth-subheading">We&rsquo;ll email you a link to choose a new one.</p>

        {sent ? (
          <div className="auth-form">
            <p className="auth-toggle" role="status">{sent}</p>
            <Link to="/login" className="auth-submit btn-primary-action" style={{ display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>
              Back to sign in
            </Link>
          </div>
        ) : (
          <form className="auth-form" onSubmit={submit}>
            {error && <div className="auth-error" role="alert">⚠️ {error}</div>}
            <div className="form-group">
              <label htmlFor="forgot-email">Email address</label>
              <input id="forgot-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </div>
            <button type="submit" className="auth-submit btn-primary-action" disabled={busy}>
              {busy ? "Sending..." : "Send me a link"}
            </button>
            <p className="auth-toggle">
              Remembered it? <Link to="/login">Sign in</Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
