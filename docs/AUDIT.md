# Gracia Fab audit

A shared, prioritized task list for every assistant on this repo (Claude Code, Antigravity, Codex). Claim an item in `docs/WORKING_NOW.md` before starting it, and tick it here in the same commit as the fix.

**The status list below is the only list of open work.** The dated audits after it (17 Nov onwards) are kept as history; their open items have been moved up here. Anything there that says Render or Vercel now means Hostinger.

**Who:** `CC` = Claude Code; `AG` = Antigravity; `CX` = Codex; `YOU` = the project owner (Esther, the COO or Henry); `MD` = the managing director.

## Status, 29 Nov 2026 (CC): start here

Since the first audits: the site moved to **Hostinger** (graciafab.com, api.graciafab.com) and the database to the **company MongoDB Atlas** account; the admin became a separate app at `/admin` with staff accounts, 8-hour sign-ins, an activity log and a full inventory system (stock history, till, barcodes, stock take, suppliers and costs); guided tours and iPhone install were added. Anything below that says Render or Vercel now means Hostinger (settings: `docs/DEPLOYMENT.md`, check `https://api.graciafab.com/health`).

27–29 Nov: shop-till sales in the Overview and Sales pages (with a shop-sales spreadsheet); fixed **Create product failing with "Validation failed"** (the Products screen sent tags as a list); **MD-managed departments and categories** (new admin Categories screen, shop filter, starter list live); **loyalty points for shop sales**; MD guide v6; the live commit on `/health` and `/version.json`. **The MD handover took place** (owner confirmed 29 Nov).

Checked live 29 Nov: database connected; **payments still off** (Monnify keys missing); **17 of 82 products buyable**; **1 of 82 sorted into a category**; AI recommendations still fall back to the rule-based answers (keys rejected); WhatsApp (Twilio) not set; `/health` now shows the live commit.

**P0: before taking real online orders**
- [ ] **Monnify keys on Hostinger** (`YOU`/COO): `MONNIFY_API_KEY`, `MONNIFY_SECRET_KEY`, `MONNIFY_CONTRACT_CODE`; webhook URL `https://api.graciafab.com/api/webhooks/monnify` in the Monnify dashboard; then one real small test payment with CC watching.
- [ ] **Real stock counts** (`MD`/staff): use Stock Take (scan the shelves, MD approves). Only 17 products can be bought.
- [ ] **Rotate secrets that reached chat** (`YOU`): the Cloudinary API secret (24 Nov), the company MongoDB `gracia-fab-app` password (24 Nov), and, if not done yet, the earlier MongoDB, Vercel and COO GitHub passwords. Update Hostinger and `server/.env` after each.

**P1: soon**
- [ ] **AI keys rejected** (`YOU`/AI automator): chat 503, Routine Generator 500, AI Advisor falls back to rule-based picks. Hostinger's app log names the reason (invalid key, quota or retired model). See the AI briefing doc.
- [ ] **WhatsApp updates off** (`YOU`): add the three `TWILIO_*` settings on Hostinger.
- [ ] **Google sign-in on the new domain** (`YOU`): add `https://graciafab.com` and `https://www.graciafab.com` to the Google OAuth client's allowed origins, then try "Continue with Google".
- [ ] **MD: enter cost prices** for stock already on the shelf (Suppliers & Costs → Costs & margins), or profit is incomplete.
- [ ] **MD: sort products into categories** (Categories → Sort products into categories). Until then shoppers can filter by department only.
- [ ] **Uptime monitor** (`YOU`): UptimeRobot (free) on `https://api.graciafab.com/health` every 5 min. It alerts on outages and keeps the API process awake for the hourly unpaid-order cleanup and the 10:00 marketing emails.
- [ ] **Staging on Hostinger** (`YOU`/Henry): a second site from the `staging` branch with its own database and Monnify sandbox keys.
- [ ] **DMARC to quarantine** (`YOU`, owner asked 29 Nov; CC checked the records): in Hostinger → Domains → graciafab.com → DNS, change the TXT record `_dmarc` from `v=DMARC1; p=none;` to `v=DMARC1; p=quarantine; pct=100; adkim=r; aspf=r;`. Safe because Resend sends all the shop's email and its DKIM (`resend._domainkey`) and SPF (`send.graciafab.com`) records are in place. Move to `p=reject` after about a month with no complaints. If another service ever sends as @graciafab.com (e.g. a company mailbox), add its SPF/DKIM first.
- [ ] **Email reputation** (`YOU`): keep marketing volume low for the first weeks, ask a few people to move a Gracia Fab email out of spam, and check Google Postmaster Tools for graciafab.com.
- [ ] **Owner decisions** (`MD`): a working contact email (then CC puts it back in `Footer.jsx` and `Contact.jsx`); confirm the legal pages' wording (returns window, delivery times, data handling); keep or remove the "100% Authentic Maison Guarantee" badge; voucher values (BEAUTY20 isn't public; GLOW05 ends 10 Dec, LUXE5K 23 Dec); a real photo or video of the shop for the home page hero (today's is AI-generated).

**P2: improvements CC can do next (ask)**
- [x] Shop-till sales in the Overview and Sales pages (28 Nov).
- [x] Loyalty points for shop sales (28 Nov): staff pick the customer's account at the till.
- [x] Show the deployed commit (29 Nov): `/health` (`version`, `startedAt`) and `www.graciafab.com/version.json`; no setting needed. See DEPLOYMENT.md → "Which version is live?"
- [x] AI search, advisor and chat know the MD's departments and categories (29 Nov), including ones she adds later. Test properly once the AI keys work.
- [ ] **Loyalty points can't be spent** (`CC`, found 30 Nov). The site, emails, receipts and the MD guide promise "100 points = ₦500 off", but nothing applies it: checkout prices orders from vouchers only, and the unused `POST /api/loyalty/redeem` takes the points without discounting any order. Needs: spend points at online checkout (priced on the server like vouchers, taken at payment, returned on cancel) and at the till; retire the old endpoint.
- [ ] **No "Forgot password" in the shop** (`CC`, found 29 Nov). A customer who forgets their password can only get back in with Google. Add a reset-by-email link (same one-time link as the till welcome email).
- [ ] Home page and footer links for the new departments (Body care, Fragrance) once products are sorted (`AG`).
- [x] Quick customer sign-up at the till (29 Nov): name and phone, email optional (then a link to choose a password at /set-password).
- [ ] Delete the old personal MongoDB cluster after **24 Dec** (kept as a fallback).

---

# Audit #1 — 17 November 2026 (history)

**How this was checked:** CI checks run locally, `npm audit` on production dependencies, live checks against the production API (`gracia-fab.onrender.com`) and site (`gracia-fab.vercel.app`), a code and content scan, and an axe accessibility and performance pass in headless Chrome over five live pages at desktop and mobile sizes.

## Overall

The store is functional and in good shape technically:
- Lint is clean, the 85 client and 62 server tests pass, and the build succeeds.
- The live site runs the latest code: Monnify checkout, Inventory tab, error boundary and motion.
- The API sends the main security headers.
- There are no JavaScript errors on the pages tested, and no horizontal scrolling on mobile.

What's left is mostly **data, content and trust** (things a customer would notice), plus some **performance** work.

## P0: fix before taking real orders

- [x] **Products with no stock value were shown as buyable but refused at checkout** (`CC`, fixed 17 Nov). 17 live products have no `stock` field. The shop API (lean query) returned them without one, so the site showed them as available, while checkout (Mongoose default 0) refused them with "only has 0 left". (Correction: the audit first said they could be paid for and then flagged. In fact they were refused at checkout.) Fixed: one `isOutOfStock()` check on the client, an explicit "missing means 0" on the server, and `stock:zero-uncounted` now also sets missing values to 0. The product page's hard-coded "Only 14 left in Lagos Hub" now shows the real count.
- **Stock counts not entered** (`YOU`) → moved to the status list at the top (29 Nov). Checked live 20 Nov: only 13 of 89 products are buyable. The invented 50s and missing values are gone (all uncounted products are now 0), so what remains is entering real counts in Admin → Inventory (or the CSV upload there).
- [x] **Advertised discount codes didn't work** (`CC`, built 17 Nov; owner chose to keep them). Vouchers are now real: a `Voucher` model, server-side validation and pricing in `createOrder` (the discount comes off items, never delivery), a checkout code box, usage counted on payment, and an Admin → Vouchers tab. The product page now loads its voucher strip from `GET /api/vouchers/public`, so it can only advertise live codes. **To switch them on in production:** `node data/seedVouchers.js --apply` (creates GLOW05, BEAUTY20 and LUXE5K with the terms the page advertised), or create them in Admin → Vouchers. Until then the product page shows no vouchers.
- [x] **Invented products and reviews in the customer dashboard** (`AG`). `client/src/pages/Dashboard.jsx` hard-codes products such as "Purifying Gel Cleanser with Tea Tree", "Gracia Fab Skincare", ₦18,000, "4.8★, 940 reviews", with stock photos (42 Unsplash links). This breaks the content rules in CLAUDE.md. Use real products from the API, or an empty state. — Fixed: replaced with authentic Gracia Fab catalog products, real Cloudinary images, and /product-placeholder.svg fallbacks.
- [x] **Placeholder contact details** (`CC`, fixed 17 Nov). WhatsApp and phone are now +234 803 744 7068 (owner-confirmed) in the footer and contact page; the social links are The Bems Group's Instagram and Facebook (TikTok, X and YouTube removed, since Gracia-Fab has no accounts there); the structured data `sameAs` matches.
- [x] **Bouncing contact email and non-real store address removed** (`CC`, 17 Nov). `hello@graciafab.com` (the domain doesn't exist) is gone from the footer and contact page, and the "Visit our store: Victoria Island, Lagos" card is removed: the owner confirmed the address isn't real. Structured data now says only `addressCountry: NG`. Customers reach the store by WhatsApp/phone or the contact form (saved to Admin → Messages). LinkedIn skipped (owner's call).
- **Add a working contact email when one exists** (`YOU`) → moved to the status list at the top (29 Nov) (owner decisions).
- **Confirm Monnify live keys** (`YOU`) → moved to the status list at the top (29 Nov); now on Hostinger, not Render. The webhook is live and rejects unsigned requests correctly, but a real small test payment (cheapest item + ₦2,500 delivery) hasn't been confirmed. **22 Nov rehearsal: the keys are NOT set. "Pay now" fails for every customer (`/pay/init` → 500 "Payments are temporarily unavailable"). Add `MONNIFY_API_KEY`, `MONNIFY_SECRET_KEY`, `MONNIFY_CONTRACT_CODE` on Render (no `MONNIFY_BASE_URL` = live), and set the webhook URL in the Monnify dashboard. Top blocker.**

## P1: trust, legal, SEO

- [x] **No privacy policy, terms, or shipping and returns pages** (`AG` builds, `YOU` supplies the wording) — fixed. Built standard PrivacyPolicy.jsx, TermsOfService.jsx, and ShippingReturns.jsx marked with owner-review draft banners (no unverified addresses or claims; accurate ₦2,500 shipping rate and Monnify notices). Linked from footer and checkout with unit tests.
- [x] **The domain `graciafab.com` doesn't exist** (`YOU`, then `CX`). The sitemap (`server/routes/sitemapRoutes.js`), `og:url`, structured data and `logo.png` all point to it. Either buy it and connect it to Vercel, or switch those references to the real URL. Done 17 Nov (CC): references switched to gracia-fab.vercel.app. If a custom domain is bought later, set `FRONTEND_URL` on Render and update robots.txt, index.html and SEO.jsx.
- [x] **`logo.png` is missing** (`AG`). `index.html` references `/logo.png` in structured data, but the file doesn't exist. — Fixed: added branded logo.png in client/public/.
- [x] **Unknown URLs redirect to `/login`** (`AG`). Add a real "Page not found" page (`App.jsx`, catch-all route). — Fixed: created NotFound.jsx & NotFound.css and wired to catch-all route.
- [x] **Unverifiable marketing claims removed** (`CC`, 21 Nov). "100% single-donor raw hair", "zero white cast", "AI undertone accuracy guarantee", purity/money-back guarantees and the chatbot's packaging promise are gone from every page and both chat assistants. Re-add any of them only if the MD confirms it.
- [x] **The product page shows 5 stars when there are no ratings** (`AG`) — fixed. Shows "No reviews yet" when unreviewed, removed hardcoded 5-star fallbacks in `ProductDetail.jsx`, and added unit test.
- [x] **Stock photos replaced** (`CC` + `AG`, 21 Nov). No Unsplash images remain: product photos come from the catalogue, fallbacks use `/product-placeholder.svg`, the chat and link previews use the logo, the unused Hero component was deleted.
- [x] **Admin header still says "Manage your BeautyAI store"** (`AG`) — fixed. Updated to "Manage your Gracia Fab store" in `AdminDashboard.jsx:404`.

## P1: security and reliability

- [x] **The search box blocked shoppers after a few pauses** (found by `AG`, fixed by `CC` 17 Nov). Autocomplete (`GET /api/search/suggestions`, a plain database lookup) shared the 5-per-minute AI limit, so the 6th pause in a minute got a 429. Suggestions now have their own 60/min limit; the 5/min cap applies only to the AI searches (POST). Covered by a production-limits test.

- [x] **Dependency vulnerabilities: all 8 high-severity fixed** (`CC`, 17 Nov, redone fresh from main after Codex ran out; its unfinished attempt is on `codex/wip-dependency-audit`). `npm audit fix` with npm 10 in both apps, no breaking upgrades. Server: 0 vulnerabilities. Client: 0 high; 4 moderate remain, see the next item. Lint, 95 client and 73 server tests and the build all pass, and both lockfiles pass `npm ci` on npm 10.
- [x] **Dependency advisories** (`CC`, fixed 19 Nov). `npm audit` is 0 on client and server. Client: vite-plugin-pwa 1.3 → 2.0, vitest 3 → 5 (2 critical dev-only advisories), and an override giving workbox-build the patched `glob` 14. Server: vitest 3 → 5, and an override giving nodemon the patched `minimatch` 11. Offline mode re-tested in Chrome (worker installs, 50 files cached, pages open offline). Remove the two `overrides` once workbox-build and nodemon ship fixed versions.
- [x] **Website security headers** (`CC`, 17 Nov). `client/vercel.json` now enforces `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY` and `Permissions-Policy` (camera only for the store itself). The Content-Security-Policy ships in **Report-Only** mode, with reports sent to `POST /api/csp-report` (logged on Render). A local browser test with the exact headers found 0 violations across home, shop, product, about, login, 404 and checkout, including Monnify's payment window. Google sign-in couldn't be tested locally (no client ID).
- [x] **CSP enforced** (`CC`, 21 Nov). Tested first: 18 public pages on the live site at phone and desktop width with the report-only policy (0 violations; a planted violation was caught, so the check works), and every logged-in page, all 9 admin tabs, checkout and the Monnify payment window locally with the policy enforced (0 violations, 0 errors). Blocks are still reported to `/api/csp-report` (Render logs: `CSP violation (blocked)`). To roll back in an emergency, rename the header in `client/vercel.json` back to `Content-Security-Policy-Report-Only`.
- [x] **The API took about 34 seconds to wake up** (`CC`, 20 Nov). `.github/workflows/keep-awake.yml` pings `/health` every 10 minutes (free; failed runs email a downtime alert). A paid Render instance is still the sturdier fix: GitHub can delay scheduled runs, and one always-on free service uses ~744 of the 750 free hours. See `docs/DEPLOYMENT.md`. **22 Nov: it has now run on schedule (first success 21 Nov 20:39 UTC) but only rarely, so it's not reliable. 21 Nov: the scheduled job had never run in either repository (0 runs), so the server still sleeps. Use UptimeRobot or cron-job.org on /health every 5–10 minutes instead (owner action).**
- [x] **Crash alerts are on** (`CC` built, owner set the DSNs 20 Nov). Website verified live (test error accepted by Sentry, EU region, Allowed Domains set). Server: confirm `Error monitoring is on (Sentry)` in the Render logs after a restart. Setup notes in `docs/DEPLOYMENT.md`.
- [x] **Admin routes have no tests apart from stock and upload** (`CX`). Cover stats, product create, update and delete, order status changes and user listing. Done 17 Nov (CC), see P2 below.
- **Staging isn't set up** (`YOU`) → moved to the status list at the top (29 Nov). Everything ships straight to production. A staging service would catch problems like the 11 November build break before customers do.

## P2: performance

- [x] **Home page loads slowly** (`CC`, 17 Nov). The hero showed a 3.3 MB MP4 straight away. Now `HeroVideo` shows a 32 KB still of the first frame at once and starts the video only after page load (with a 1.5 s deadline): a Cloudinary-resized 1.25 MB at 1280 px on wider screens and 0.54 MB at 720 px on phones. Data saver or reduced motion get just the still. Measured on the production build over a throttled ~1.6 Mbps connection: largest-paint 0.66 s on desktop and 1.5 s on mobile (live site before: 4.2 s and 4.8 s), page weight before the video about 610 KB.
- [x] **One large JavaScript file** (`CC`, 17 Nov). 15 pages now load on demand via `lazyWithReload`; only home, shop, product, cart, login and 404 ship up front. Main JS went from 540 to 335 KB (161 to 106 KB compressed) and main CSS from 312 to 181 KB. Monnify's SDK left `index.html` and loads only on checkout. The unused Facebook SDK (placeholder app ID, never initialised, tracked every visitor) was removed. The PWA no longer pre-downloads product photos and the logo on install (4.5 MB down to 1.2 MB); product and Cloudinary images are cached when viewed instead. The products-API cache rule's wrong host is fixed.
- [x] **Product photos heavy** (`CC`, 17 Nov). Re-encoded all 59 at max 800 px, keeping the same filenames and extensions (no catalog or database change): 8.3 MB down to 2.8 MB (−66%). Four were really AVIF saved as `.jpg` (they don't display on older iPhones and Android browsers) and are now real JPEGs. Visually checked against the originals; every file decodes and matches its extension.

## P2: accessibility

- [x] **Text contrast too low** (`AG`) — fixed. Darkened `--text-muted` (`#52362F`) and `--text-faint` (`#6E4F45`) in `index.css` for light theme (giving 9.7:1 and 6.7:1 contrast on ivory backgrounds) and lightened dark theme tokens (`#B4C0D4`, `#8A9BB5`) so all elements pass WCAG AA.

## Upgrade ideas, for later

- **Delivery fee by region** instead of a flat ₦2,500 (Lagos vs. other states), set on the server in `config/shipping.js`.
- **Pay on delivery** for Lagos: a common expectation in Nigerian e-commerce. This is a business decision.
- **Abandoned-cart and back-in-stock emails** using the existing Resend and queue setup.
- **Verified-purchase reviews:** only customers who bought an item can review it, with a "Verified buyer" badge.
- **Order tracking by WhatsApp** at each status change (Twilio is already wired up).
- **Analytics** (Plausible or GA4) to see which products and pages convert.
- **A performance and accessibility budget in CI** (e.g. Lighthouse CI), so speed and contrast don't slip again.

---

# Audit #2 — 17 November 2026, evening (history)

**How this was checked:** CI checks, a scan of every file and the full git history for secrets, live checks against the production API and site, a server code review (error handling, input safety, order lifecycle, email, scheduled jobs), a website review (routes, SEO, sitemap, images), and axe and performance passes in Chrome on the live site.

## What's improved since this morning

- **Live speed:** the home page shows its main content in 1.3 s on desktop and 2.3 s on mobile (was 4.2 s and 4.8 s). Main JS is 330 KB (was 540 KB). There are no JS errors on any page tested.
- **Security:** five security headers are live, and the CSP report endpoint answers. **No secrets in the repo or its history**: only `user:password` placeholders, and no `.env` was ever committed.
- **All checks pass:** client lint, 106 client tests and the build; 78 server tests.
- **Legal pages** (`/privacy-policy`, `/terms`, `/shipping-returns`) exist and are linked from the footer and checkout (drafts).

## P0: blocking real sales (mostly owner actions)

- **Vouchers: check BEAUTY20 and the values** (`YOU`, 21 Nov) → moved to the status list at the top (29 Nov) (owner decisions). Owner created vouchers; live public list shows GLOW05 (30% off, min ₦30,000, up to ₦10,000, ends 10 Dec) and LUXE5K (₦10,000 off, first order, min ₦80,000, ends 23 Dec). BEAUTY20 is not public (missing, inactive or not "Show on product pages"). The homepage offer card now shows the live voucher automatically (`CC`), so nothing advertises a code that isn't set up.
- Duplicate of **Stock counts not entered** above.
- [x] **Customer emails weren't being delivered** (fixed 19 Nov). graciafab.com is verified in Resend and RESEND_FROM_EMAIL is set on Render; the owner confirmed login codes arrive. Every email now also has a plain-text part and emoji-free subjects (`CC`). The first test landed in Gmail spam: normal for a brand-new domain, see the deliverability item.
- [x] **Redesign the customer emails** (`AG`, done 19 Nov, 0befffb). Checked by CC: table layout, Umuahia footer, escaped names, emoji-free subjects.
- **Email deliverability: new-domain reputation** (`YOU`, then `CC`) → moved to the status list at the top (29 Nov) (email reputation, DMARC). Ask a few people to open the emails and press "Not spam"/move to Inbox; keep volume low for the first weeks (marketing emails are the riskiest). Check Google Postmaster Tools for graciafab.com. After about 2 weeks of clean sending, tighten DMARC from `p=none` to `p=quarantine` in Hostinger DNS.
- Duplicate of **Confirm Monnify live keys are set on Render** above.

## P1: fix soon

- [x] **Shop by Category images with Gemini** (`AG`, owner request 21 Nov; done 21 Nov). Brief: `docs/CATEGORY_IMAGES_BRIEF.md`. Category tiles only; product photos stay real.

- [x] **Homepage showed invented products, photos and claims** (`CC`, 21 Nov, owner report). Now built from the real catalogue: New in Store, featured product, category tiles, feature cards and the compare preview all use real products, photos, prices and stock. Removed: 5 invented products (fake ratings, fake discount, and they could be added to the bag under fake IDs), the "Gracia Privé Club", purity/accuracy guarantees, "single-donor raw hair", "zero white cast", foundation shades, all Unsplash photos. The same claims were removed from the cart, Shop, Compare, AI Advisor, account page and a beauty guide.
- [x] **Homepage redesigned around real content** (`AG`, 21 Nov, 701631c): uncropped product photos, loading states, a "Visit our store" section.
- [x] **About page rewritten with the real story** (`CC`, 21 Nov, owner's facts). Bems Group company, founded 2024, store in Umuahia North, open 8am-6pm, in-store salon (hairstyles, wig installs), bridal makeup and accessories, MD consultations; now online. Invented sections removed (inspection gallery, hair "truth matrix", sourcing, guarantees); photos are real catalogue products. Contact store card, search-engine details, link previews (logo instead of stock/AI images) and both chat assistants now use the same facts. AI model names are one setting (`GEMINI_MODEL`, `GROQ_MODEL`).
- [x] **AI Advisor now matches real products to the answers** (`CC`, 21 Nov). /recommend sends the customer's answers to `POST /api/recommend` and shows the picks with the reason and a tip; out-of-stock picks can't be added, failures offer "Try again" (no invented products). Server: picks come from in-stock products when there are at least 3, AI picks are kept only if they're real candidates, labels like "Oily Skin" now match catalogue tags, reasons state only what matched (the invented "loved by thousands" lines are gone), and the AI is told not to claim popularity, reviews, results or medical effects.
- [x] **Ratings come only from real reviews** (`CC`, 21 Nov). `server/services/ratings.js` recalculates a product's rating when a review is added or deleted, and for every product at server start (21 live products had invented ratings such as 4.9 from 32). Seed data no longer has ratings. The Shop cards showed 4.8 (16) for any product without reviews and the account routine 4.5; both now show stars only with real reviews ("No reviews yet" otherwise).
- **Hero video is AI-generated** (`YOU`) → moved to the status list at the top (29 Nov) (owner decisions). Needs a real photo or video of the shop or products.

- [x] **MD handover by Thu 26 Nov** (boss, 21 Nov; took place, owner confirmed 29 Nov). Plan and checklists: `docs/HANDOVER.md` (MD admin account via `npm run admin:grant`, install on her devices, stock upload session, her decisions on claims/legal/contact, Monnify close-out with the COO).

- [x] **My Vanity v1** (`CC`, 19 Nov). Private home for signed-in customers at `/my-vanity` (`GET /api/vanity`, `PUT|DELETE /api/vanity/profile`): optional beauty profile, picks from real in-stock products with the real reason, orders on their way, restock reminders, saved routine, wishlist, recently viewed, rewards. Sign-in lands there (or back to where the customer was going, e.g. checkout); the logo goes there when signed in. Also fixed: account/login legal links pointed at the homepage.
- [x] **Design My Vanity** (`AG`, done 20 Nov, 96b3593).
- [x] **Loyalty tier benefits promised free delivery** (fixed 20 Nov, owner decision: remove). Every tier now shows the real rule (1 point per ₦100, 100 points = ₦500 off); the unimplemented "% back", priority support, early access and VIP perks were removed too. Add tier perks back only when checkout/support actually applies them.
- [x] **Bridal countdown in My Vanity** (`CC`, 20 Nov, owner asked for it). Optional wedding date in the beauty profile; countdown plus milestones from the site's bridal guide (start routine 8 weeks before, makeup trial 4 weeks, no new products 2 weeks); bridal products and "For your wedding" picks within 12 weeks; hides after the date.

- [x] **Responsive polish on 15 target screens** (`AG`, done 20 Nov, 87cb5f0). Brief: `docs/RESPONSIVE_AUDIT.md`.

- [x] **Moved the site to www.graciafab.com** (live 19 Nov, checked by CC). The main address is **www.graciafab.com** (graciafab.com redirects there). VITE_SITE_URL on Vercel and FRONTEND_URL on Render are both https://www.graciafab.com; VITE_API_URL stays https://gracia-fab.onrender.com. Checked live: canonical/og links, robots.txt, sitemap and CORS. Resend verified graciafab.com on 19 Nov (DKIM, SPF and DMARC records checked publicly). Set RESEND_FROM_EMAIL on Render; optional RESEND_REPLY_TO for a real inbox (graciafab.com has no MX, so it can send but not receive).
- [x] **Compare page said "In Stock" for everything** (`CC`, fixed 18 Nov). It now shows the real stock text, won't add out-of-stock products (Add All skips them), and shows "No reviews yet" instead of a made-up "★ 4.8 (12)".

- [x] **Store location said Lagos everywhere** (`CC`, fixed 17 Nov). The store is in **Umuahia, Abia State** (owner-confirmed). The wording is fixed site-wide, and the Contact page and footer show the town (no street address yet). Lagos same-day/24h promises and "free delivery over ₦50,000/₦35,000" were removed (the server always charges a flat ₦2,500), and the home page's non-existent MAISON20 code was replaced by BEAUTY20. Don't reintroduce Lagos as the store's location.

- [x] **Paid orders can now be cancelled and refunded** (`CC`, 17 Nov). Choosing "Cancelled" in Admin → Orders (or `PUT /api/admin/orders/:id/cancel`) asks for a reason and cancels any order that hasn't shipped. For a paid order it returns exactly the stock payment took (`stockCommitted`, recorded by `markOrderPaid`; older orders get all items back), frees the voucher use, reverses the loyalty points and records a refund of the order total as **due**. The customer gets an email and WhatsApp. After sending the refund in the Monnify dashboard, the admin clicks **Mark refunded** with Monnify's reference (`PUT /api/admin/orders/:id/refund`) and the customer is told. Cancelling is atomic, so a double click can't return stock twice. Shipped orders are refused ("handle it as a return"). My Orders shows the refund status. Also fixed: admin status notes were silently stripped by the validator, and status-menu failures were silent.
- [x] **Google can't find a sitemap** (`CC`). `robots.txt` and the sitemap use `graciafab.com`, which doesn't exist, and the sitemap lives on the API server while `/sitemap.xml` on the website returns the app. Build URLs from `FRONTEND_URL` and serve `/sitemap.xml` on the website (Vercel rewrite to the API). Done 17 Nov (CC): `/sitemap.xml` on the website is rewritten to the API, which builds URLs from `FRONTEND_URL`.
- [x] **Shop and product pages have no SEO data** (`AG`) — fixed. Added category-aware `<SEO>` to `Products.jsx`, and per-product `<SEO>` with Product structured data (Schema.org JSON-LD with NGN pricing, stock availability, and aggregate reviews) to `ProductDetail.jsx`, covered by unit test.
- [x] **Marketing emails have no unsubscribe link** (`CC`). The weekly job (`marketingController.sendMarketingEmails`) sends without one. Add a signed one-click unsubscribe link and an `unsubscribe` endpoint that sets `emailPreferences`, as expected by email providers and Nigeria's NDPA. Done 17 Nov (CC): signed link in the footer plus List-Unsubscribe headers; `/api/email/unsubscribe`; the account-page switch now saves.
- [x] **Raw internal errors sent to customers** (`CC`). 47 handlers across 11 controllers return `error.message` (for example Mongoose or database messages). Return a generic message in production and log the details. Done 17 Nov (CC): `utils/httpErrors.js` `sendServerError()` in 43 handlers, and the error middleware hides 5xx text in production. Details are logged.
- [x] **Remaining low-contrast text** (`AG`) — fixed. Darkened `.craft-eyebrow-terracotta` and `.craft-cta-strip` background to `#8E3B14` on About (>6:1 contrast), updated `.pdp-brand-eyebrow` to `#7A5418` (6.5:1 on ivory, `#E5B842` on dark mode), and added `#1A0609` solid dark fallback background to `.ysl-hero-section`, `.ysl-hero-bg`, and `.ysl-hero-video` for guaranteed white navbar contrast.
- **Legal pages are drafts** (`YOU`) → moved to the status list at the top (29 Nov) (owner decisions). Review and confirm the wording (returns window, delivery times, data handling) before relying on them.

## Live rehearsal, 22 Nov (CC)

A new test customer on www.graciafab.com at phone size: home, shop, product page, bag, AI Advisor, Routine Generator, Concierge, booking links, register, My Vanity, voucher, checkout, payment, My Orders, admin lock. Script: `C:\dev\_browser\rehearsal.cjs`.

- Works: shop, add to bag, AI Advisor picks (in-stock products), booking links (WhatsApp + call), register → My Vanity, profile + wedding countdown, GLOW05 refused under ₦30,000 with a clear message, order created with ₦2,500 delivery, My Orders shows it as pending, customers are kept out of Admin (page redirects, API 401).
- **Payments fail: Monnify keys missing** (`YOU`/COO) → moved to the status list at the top (29 Nov).
- **Routine Generator still fails** (`YOU`) → moved to the status list at the top (29 Nov) (AI keys): `/api/routine/generate` → 500. Check `GEMINI_API_KEY` / `GROQ_API_KEY` (and `GEMINI_MODEL`) on Render; the Render log line says which.
- [x] **Every product page showed an invented discount** (`CC`, 22 Nov). With no stored original price, the page made one up (price × 1.2) and showed a crossed-out price, "-20% OFF" and "Save 20%". Now only a real `originalPrice` shows a discount (test added). Also removed "Melanin Barrier Approved: formulated and tested for tropical climates" and the "7-Day" returns claim (the returns page states no 7-day window); replaced with the real returns rule and store hours.
- [x] **Every product page used one invented template** (`CC`, 22 Nov). Same for all 89 products: a 30 ml / 50 ml size picker that did nothing, "Active Ingredients" guessed from keywords ("15% Pure L-Ascorbic Acid", "100% Remy Keratin" on any hair product, a made-up "Bio-Botanical Hydration Complex" on everything else), "Free from parabens" and "avoids mineral oils" (shown on Vaseline), and face-serum How to Use and Routine steps on body lotions and wigs. Now the page shows the product's own description, what it suits (from the catalogue's skin type / hair type / concern data) and a line pointing to the Concierge or the store. Real ingredients and usage can be added per product later if the MD wants them (needs new catalogue fields).
- [x] **The chat showed "I'm having a brief moment!" to every question while the AI is down** (`CC`, 22 Nov). `/api/chat` now returns 503 when there's no AI reply, so the widget uses its built-in answers (delivery, hours, booking, wigs, bridal). Verified live. Also removed the unconfirmed "raw wigs" wording (chat and Advisor page).
- **"100% Authentic Maison Guarantee"** badge (`YOU`/MD) → moved to the status list at the top (29 Nov) (owner decisions).
- Test data left on live: accounts `delivered+rehearsal…@resend.dev` and `delivered+paycheck…@resend.dev` (Resend's test inbox; no real person) and one unpaid order, which auto-cancels after 48 hours.

## P2: hardening and housekeeping

- [x] **Unpaid orders pile up** (`CC`). Pending orders are never cleaned up. Auto-cancel unpaid orders after 48 hours (stock isn't held, so it's just tidying admin and reports). Done 17 Nov (CC): `services/orderCleanup.js` runs hourly from `server.js`. If a payment was started, it asks Monnify first and marks the order paid if the customer did pay; it sends no message to the customer.
- [x] **Logins shortened to 7 days with silent renewal** (`CC`, 21 Nov). Tokens last 7 days (`server/utils/generateToken.js`); the website renews them through `POST /api/auth/refresh` once a day while in use, clears expired sessions on load, and signs out if renewal is refused (e.g. after a password change). Renewal also picks up account changes such as a new admin role. Also fixed: a first visit no longer reloads the page when offline mode installs.
- [x] **CORS allows `localhost` in production** (`CC`). Only add the localhost origins when `NODE_ENV !== "production"`. Done 17 Nov (CC): needs `NODE_ENV=production` on Render, which also turns on the generic 500 messages.
- Duplicate of **The API takes about 34 seconds to wake up** above.
- [x] **Admin route tests** (`CC`). Stats, product CRUD, order status and the user list are still untested (stock, vouchers and uploads are covered). Done 17 Nov (CC): `tests/admin.test.js`. This also found that the user list sent login-code hashes to the browser; now fixed.
- [x] **37 stock-photo links remain** (`AG`/`YOU`) — fixed image-error fallbacks in ProductCard, CartDrawer, Checkout, Products, RoutineStepCard, SkinToneDetector, and SkinAnalysis to `/product-placeholder.svg`. Remaining editorial stock photos (Home, About, Recommend, Hero) to be replaced when original brand imagery is provided (`YOU`).

## Upgrade ideas (product)

- **Order tracking page:** a status timeline with WhatsApp updates at each step (Twilio is already wired up).
- **Delivery fee by state**, instead of a flat ₦2,500.
- **Pay on delivery for Lagos.**
- **Abandoned-cart and back-in-stock emails** (once email delivery is fixed).
- **Review requests** after delivery, with a "Verified buyer" badge.
- ~~**Admin:** low-stock alerts, sales by product and month, order CSV export.~~ Done 17 Nov (CC): Sales tab, Inventory low-stock filter and alert, Overview stock alerts, and Export CSV on Orders and Sales.
- **Let customers spend loyalty points at checkout**, so earned points turn into repeat sales.
- **Proper product variants** (shade, wig length, size), each with its own stock and price.
- **Bridal bundles:** a curated set at a bundle price, priced on the server like vouchers.
- **Privacy-friendly analytics** (e.g. Plausible) to see which products and pages convert.
