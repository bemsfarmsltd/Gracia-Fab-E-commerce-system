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
  // Refined line icons in a consistent editorial stroke style; active tabs
  // pick up a subtle tint via .bnav-icon-fill.
  const paths = {
    home: (
      <>
        <path
          className="bnav-icon-fill"
          d="M4 10.6 12 3.8l8 6.8V19a2 2 0 0 1-2 2h-3.5v-5.5a2.5 2.5 0 0 0-5 0V21H6a2 2 0 0 1-2-2z"
        />
        <path d="M3.2 10.6 12 3.4l8.8 7.2" />
        <path d="M5 9.8V19a2 2 0 0 0 2 2h3v-5.2a2 2 0 0 1 4 0V21h3a2 2 0 0 0 2-2V9.8" />
      </>
    ),
    shop: (
      <>
        <path
          className="bnav-icon-fill"
          d="M5.4 8.5h13.2l1 10.3a2 2 0 0 1-2 2.2H6.4a2 2 0 0 1-2-2.2z"
        />
        <path d="M5.4 8.5h13.2l1 10.3a2 2 0 0 1-2 2.2H6.4a2 2 0 0 1-2-2.2z" />
        <path d="M9 8.5V6.6a3 3 0 0 1 6 0v1.9" />
        <path d="M9.2 12a.6.6 0 1 0 0 .01M14.8 12a.6.6 0 1 0 0 .01" />
      </>
    ),
    vanity: (
      <>
        <ellipse className="bnav-icon-fill" cx="12" cy="10.2" rx="5.6" ry="6.7" />
        <ellipse cx="12" cy="10.2" rx="5.6" ry="6.7" />
        <path d="M12 16.9V20.5M8.2 20.5h7.6" />
        <path d="M18.8 4.2v2.4M17.6 5.4h2.4" />
      </>
    ),
    account: (
      <>
        <circle className="bnav-icon-fill" cx="12" cy="8.2" r="3.8" />
        <circle cx="12" cy="8.2" r="3.8" />
        <path d="M4.8 20.5c1.3-3.6 4-5.5 7.2-5.5s5.9 1.9 7.2 5.5" />
      </>
    ),
  };
  return (
    <span className="bnav-icon-wrap" aria-hidden="true">
      <svg
        className="bnav-icon"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {paths[name]}
      </svg>
    </span>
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
        <header className="bnav-sheet-header">
          <h2 id="bnav-sheet-title" className="bnav-sheet-title">{user ? `Hi, ${firstName}` : "Your account"}</h2>
        </header>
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
