import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { VANITY_PATH } from "../utils/afterLogin";
import { bottomNavHidden } from "../utils/bottomNav";
import "./BottomNav.css";

// Phones only (CSS shows it at 767px and narrower): the menu sits along the
// bottom of the screen, like Chrome's, within thumb reach. Home, Shop,
// Vanity and Account; Account opens a panel that slides up from the
// bottom. Tablets and computers keep the top menu (Navbar.jsx), which hides
// its ☰ drawer at this width.


function Icon({ name }) {
  // Simple line icons (inherit the text colour), so the bar stays calm.
  const paths = {
    home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
    shop: <><path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
    vanity: <><path d="M12 3.5 13.9 8l4.6.4-3.5 3 1.1 4.6L12 13.6 7.9 16l1.1-4.6-3.5-3L10.1 8z" /><path d="M5 20h14" /></>,
    account: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
  };
  return (
    <svg className="bnav-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function AccountSheet({ open, onClose }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const panelRef = useRef(null);

  // Close on Escape, keep focus in the panel while it's open.
  useEffect(() => {
    if (!open) return undefined;
    const first = panelRef.current?.querySelector("a, button");
    first?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  const go = () => onClose();
  const firstName = user?.name?.split(" ")[0];

  return (
    <div className="bnav-sheet-layer">
      <button type="button" className="bnav-backdrop" aria-label="Close account menu" onClick={onClose} />
      <div className="bnav-sheet" role="dialog" aria-modal="true" aria-labelledby="bnav-sheet-title" ref={panelRef}>
        <span className="bnav-handle" aria-hidden="true" />
        <h2 id="bnav-sheet-title" className="bnav-sheet-title">{user ? `Hi, ${firstName}` : "Your account"}</h2>
        {user ? (
          <nav className="bnav-sheet-links" aria-label="Account">
            <Link to="/dashboard" onClick={go}>My Account</Link>
            <Link to="/my-orders" onClick={go}>My Orders</Link>
            <Link to="/wishlist" onClick={go}>Wishlist</Link>
            {user.isAdmin && <Link to="/admin" onClick={go}>Admin portal</Link>}
          </nav>
        ) : (
          <div className="bnav-sheet-auth">
            <p className="bnav-sheet-note">Sign in to see your orders, points and beauty profile.</p>
            <Link to="/login" onClick={go} className="bnav-btn bnav-btn-primary">Sign in</Link>
            <Link to="/register" onClick={go} className="bnav-btn">Create account</Link>
          </div>
        )}
        <p className="bnav-sheet-eyebrow">More</p>
        <nav className="bnav-sheet-links bnav-sheet-more" aria-label="More">
          <Link to="/recommend" onClick={go}>Beauty Advisor</Link>
          <Link to="/about" onClick={go}>About us</Link>
          <Link to="/contact" onClick={go}>Contact</Link>
        </nav>
        {user && (
          <button
            type="button"
            className="bnav-signout"
            onClick={() => {
              onClose();
              logout();
              navigate("/login");
            }}
          >
            Sign out
          </button>
        )}
      </div>
    </div>
  );
}

export default function BottomNav() {
  const location = useLocation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const hidden = bottomNavHidden(location.pathname);

  // Close the panel when the page changes (state adjusted during render).
  const [prevPath, setPrevPath] = useState(location.pathname);
  if (prevPath !== location.pathname) {
    setPrevPath(location.pathname);
    setSheetOpen(false);
  }

  // Lets page CSS leave room for the bar (and lift the chat bubble etc.).
  useEffect(() => {
    document.documentElement.classList.toggle("has-bottom-nav", !hidden);
    return () => document.documentElement.classList.remove("has-bottom-nav");
  }, [hidden]);

  if (hidden) return null;
  const path = location.pathname;
  const tabs = [
    { to: "/", label: "Home", icon: "home", active: path === "/", tour: "bnav-home" },
    { to: "/products", label: "Shop", icon: "shop", active: path.startsWith("/products"), tour: "nav-products" },
    // Signed out, My Vanity sends them to sign in and back (ProtectedRoute).
    { to: VANITY_PATH, label: "Vanity", icon: "vanity", active: path === VANITY_PATH, tour: "bnav-vanity" },
  ];

  return (
    <>
      <nav className="bnav" aria-label="Main">
        {tabs.map((t) => (
          <Link key={t.to} to={t.to} className={`bnav-tab ${t.active ? "active" : ""}`} aria-current={t.active ? "page" : undefined} data-tour={t.tour}>
            <Icon name={t.icon} />
            <span className="bnav-label">{t.label}</span>
          </Link>
        ))}
        <button
          type="button"
          className={`bnav-tab ${sheetOpen || ["/dashboard", "/my-orders", "/wishlist"].includes(path) ? "active" : ""}`}
          onClick={() => setSheetOpen((o) => !o)}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          data-tour="account"
        >
          <Icon name="account" />
          <span className="bnav-label">Account</span>
        </button>
      </nav>
      <AccountSheet open={sheetOpen} onClose={closeSheet} />
    </>
  );
}
