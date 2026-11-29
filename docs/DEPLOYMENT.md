# Deployment

Production runs on **Hostinger** since 23 Nov 2026 (moved from Render and Vercel):

| Site | What | Built from |
|---|---|---|
| `graciafab.com` / `www.graciafab.com` | the website (Vite build, static files + `client/public/.htaccess`) | `client/` |
| `api.graciafab.com` | the API (Node + Express) | `server/` |

Database: MongoDB Atlas in the **company account** (cluster `gracia-fab`, database `gracia-fab`) since 24 Nov 2026; the old cluster is kept untouched until 24 Dec as a fallback, then deleted. Copy script: `npm run db:copy-to-company`. Background jobs: Redis (Upstash). Images: Cloudinary.

## Is everything set? Check /health

Open `https://api.graciafab.com/health`. It shows, as true/false only (never the values):

- `databaseConnected`: the API is talking to MongoDB.
- `settings`: which settings exist on the host.
- `missingRequired`: what still has to be added. Empty = done.
- `status`: `healthy` only when the database is connected and nothing required is missing; otherwise `degraded`.

## Which version is live?

After pushing to `main` (and CI passing), check both halves of the deploy against `git log -1 --format=%h`:

- **API:** `https://api.graciafab.com/health` → `version` (short commit), `commit`, `branch`, `startedAt` (when this deploy started) and `versionSource`.
- **Website:** `https://www.graciafab.com/version.json` → `version`, `commit`, `builtAt`. Every page also carries `<meta name="app-version">`.

The website reads the commit from the git checkout it is built in (`client/scripts/version.js`). The API (`server/utils/appVersion.js`) reads it from the checkout, or, when the host runs a copy without `.git` (Hostinger does), from `server/version.json`, which `npm install` writes from the checkout (`server/scripts/writeVersion.js`); `versionSource` says which (`git` or `file`). No setting is needed. If `versionSource` is `"unknown"` (version `dev`), set `APP_VERSION` in its build or start command from the commit (for example `APP_VERSION=$(git rev-parse HEAD)`), not as a fixed value.

## API settings (Hostinger → api.graciafab.com → Node.js app → Environment variables)

Copy the values from the old Render service (Environment tab) where it still exists; it's the same project, same values, unless marked "new".
Never paste these into chat, code or documents. After saving, restart the app.

| Variable | Required | Value / where it comes from |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `MONGO_URI` | yes | Atlas → Connect → Drivers. **Also** Atlas → Network Access: add the Hostinger server's outgoing IP (or `0.0.0.0/0`), or the connection is refused |
| `JWT_SECRET` | yes | same as before. A new one logs everybody out |
| `FRONTEND_URL` | yes | **new**: `https://www.graciafab.com` |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REPLY_TO` | key yes | resend.com. Without the key no login codes are emailed, so nobody can log in |
| `MONNIFY_API_KEY`, `MONNIFY_SECRET_KEY`, `MONNIFY_CONTRACT_CODE` | yes | Monnify → Developers (live keys). Webhook URL there: **new** `https://api.graciafab.com/api/webhooks/monnify` |
| `CLOUDINARY_URL` | yes | Cloudinary dashboard → API environment variable. Without it admin photo uploads are refused |
| `REDIS_URL` | yes | Upstash → database → `rediss://…` URL. Without it order emails and WhatsApp messages are **not sent** (only logged) |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | for AI | Google AI Studio, console.groq.com. `GEMINI_MODEL` / `GROQ_MODEL` optional |
| `GOOGLE_CLIENT_ID` | for Google login | Google Cloud → Credentials. Add `https://graciafab.com` and `https://www.graciafab.com` to the client's Authorised JavaScript origins |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` | for WhatsApp | Twilio console |
| `SENTRY_DSN` | optional | Sentry project `gracia-fab-server` |
| `UNSUBSCRIBE_SECRET` | optional | falls back to `JWT_SECRET` |
| `APP_VERSION` | not needed | only if /health shows `versionSource: "unknown"` (see "Which version is live?"); a fixed value goes stale on the next deploy |

`PORT` is set by Hostinger; don't add it.

## Website settings (Hostinger → graciafab.com → build environment)

These are read when the site is **built**, so rebuild after changing them.

| Variable | Value |
|---|---|
| `VITE_API_URL` | `https://api.graciafab.com` (also the default in `client/src/config.js`) |
| `VITE_SITE_URL` | `https://www.graciafab.com` |
| `VITE_GOOGLE_CLIENT_ID` | same as the API's `GOOGLE_CLIENT_ID` |
| `VITE_SENTRY_DSN` | optional, Sentry project `gracia-fab-web` |

## Scheduled jobs

`server/server.js` runs two timers inside the API process: unpaid orders are cancelled after 48 hours (hourly), and marketing emails go out at 10:00. They only run while the Node process is running. If Hostinger stops the app when idle, they're skipped, so check that the app stays running (or ping /health every 10 minutes from UptimeRobot).

## Staging

The `staging` branch deployed to Render and Vercel. There's no staging site on Hostinger yet, so test locally (`CLAUDE.md` → Commands) before pushing to `main`. When one is set up, give it its own database and Redis (shared queue names would let staging jobs send real customer messages) and Monnify **sandbox** keys.

## Crash alerts (Sentry)

The server and website report crashes to Sentry once a DSN is set; without one nothing is sent.

1. Free account at sentry.io; pick the data region once (it can't be changed later).
2. Two projects: **Node.js / Express** `gracia-fab-server` and **React** `gracia-fab-web`. Skip the wizards.
3. Put the server DSN in `SENTRY_DSN` on the API and the web DSN in `VITE_SENTRY_DSN` on the website (then rebuild).
4. Keep the default "new issue" email alert in each project.

What's reported: every 500 from the API, failed email/WhatsApp/points jobs, failed scheduled jobs, uncaught server errors and page crashes. Never sent: request bodies, cookies, auth headers, IP and email addresses, secret link parameters (`server/utils/monitoring.js`, `client/src/utils/monitoring.js`).
