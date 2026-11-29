// Pages where the phone bottom bar (components/BottomNav.jsx) would get in
// the way: signing in, paying, the admin.
const HIDDEN = [/^\/login/, /^\/register/, /^\/verify-code/, /^\/set-password/, /^\/forgot-password/, /^\/checkout/, /^\/order-confirmation/, /^\/admin/];

export const bottomNavHidden = (pathname) => HIDDEN.some((rx) => rx.test(pathname));
