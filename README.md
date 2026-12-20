# SnapScoreCard: table tennis, padel and pickleball scorecard reader

Upload a photo of a **table tennis, padel or pickleball** scorecard. SnapScoreCard works out the sport, reads the card with Claude's vision model and gives you:

1. **A digital copy** you can check and edit, then export as **PDF, Word (.doc), CSV, plain text, Markdown or JSON**.
2. **A result image ready for social media** (Instagram post 4:5, square 1:1 or story 9:16, all 1080px wide). You can change the headline, message, hashtags and theme, and choose whether to show the photo.

It handles uploads the way imgur does: **Browse files** and **Take photo** in the middle of the upload card, drag and drop, or paste with Ctrl+V, with a quiet *Try a sample card* link below. A **How to use** page (`#/help`) explains each step in detail. Every scorecard is saved on your device, and you can turn any of them into a **public share link** (`/s/<id>`) that anyone can open.

| Result page (light theme) | Social post |
|---|---|
| ![Result page](docs/digital-copy.png) | ![Social post](docs/social-post.png) |

## Quick start

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...   # your Claude API key
npm start                              # http://localhost:3000
```

**Try a sample card** works without an API key, so you can try the whole interface first.

## Sports

| | Table tennis | Pickleball | Padel |
|---|---|---|---|
| Scored unit | Games to 11 (win by 2) | Games to 11, 15 or 21 (win by 2) | Sets of games (6-4, 7-5, 7-6 with tiebreak) |
| Validation | Flags e.g. 11-10 | Flags e.g. 11-10, uses the "Games to" setting | Flags e.g. 7-3; accepts a 10-point match tiebreak |
| Extras | | "Games to" field | Tiebreak box per set, shown as 7-6(5) |

- **Auto-detect by default.** Claude identifies the sport from headings, logos, league names and the shape of the scores, and returns a confidence level. When it isn't sure (for example, a bare grid of 11-point games), the review screen asks "Is this pickleball?" with one-tap answers.
- **Optional picker.** Small pills with sport icons sit at the top of the upload card: *Auto-detect · Table tennis · Padel · Pickleball*. A chosen sport is sent to Claude as a hint, and the choice is remembered on the device. "Try a sample card" shows the chosen sport's demo.
- **Review.** The sport can be changed at any time. Table headings, tiebreak boxes, validation, export columns and default hashtags all follow it. Scores that break the sport's rules get a red outline and a line in "Double-check these".
- **Social card.** A sport icon badge sits next to the top line and a large faint sport watermark fills the lower corner, so the sport reads at a glance. Each sport also has its own faint court drawing (table, padel court with glass walls, pickleball court with the kitchen), its name in the top line, "SET BY SET" chips for padel, and doubles pairs on two lines.
- Cards saved before multi-sport support open as table tennis.

| Padel | Pickleball |
|---|---|
| ![Padel social card](docs/social-padel.png) | ![Pickleball social card](docs/social-pickleball.png) |

Sport icons are defined once as SVG path data in `public/js/icons.js` and used both as inline SVG (pills, guide) and on the canvas (via `Path2D`).

The rules live in `public/js/sports.js` and are shared by the browser, the exports and the server.

## PDF uploads

Browse or drop a PDF as well as a photo. pdf.js (loaded from cdnjs only when a PDF is picked) turns pages into JPEGs in the browser, so the server still only receives images.

- **One page:** read like a photo.
- **Several pages:** a picker shows page thumbnails (first 20). Choose **A scorecard on each page** (each page is a separate read and card, one scan each) or **One scorecard over several pages** (up to 8 pages sent together in one read, one scan). The picker shows how many scans it will use and blocks a batch you don't have scans for.
- `POST /api/extract` accepts `images: [...]` (up to 8) for one scorecard, besides `image`. Pages read together are sent smaller (1600px, falling back to 1200/1000px) to stay under Vercel's 4.5 MB request limit. `ai_calls.pages` logs how many pages a read had.

## Result page: Check → Choose → one focused flow

After a photo is read, the result page is a short step flow instead of one busy screen:

1. **Check scores**: the photo beside the editable data, with flags for hard-to-read or impossible scores. A sticky **Looks right · Continue** bar leads on.
2. **Choose**: three big options. **Post to social** makes the result image, **Share a link** creates a public page, **Download files** gives PDF, Word, CSV or JSON. Each card shows a status once done (for example "● Link is live").
3. **The chosen flow**, on its own screen with only its controls and a sticky action bar: *Download image* / *Share image…*, the public-link manager, or the file formats.

When an aim's main action succeeds, a **"✓ Done. What next?"** row offers the other aims, **Edit scores** and **Upload another**, so one scorecard can be posted, linked and downloaded without starting over. The step bar under the title moves between steps (step 3 remembers the last aim). Each step has its own address (`#/card/<id>/<step>`), so the browser's Back button walks back through the steps. New uploads open on Check; cards reopened from History open on Choose; **Edit / Open to update** on the Links page and the **Public link live** pill open the link flow.

## Navigation and support

- Below 720px the top-bar links fold into a menu button (☰) that opens a full-width dropdown. It closes on a choice, a tap outside or Escape. The theme button stays visible beside it.
- A footer on every page (app, public share pages, 404) links to Ko-fi (no name shown). A "Enjoying SnapScoreCard?" support card sits at the bottom of the upload page and the guide. All links go to https://ko-fi.com/kipergil.

## Feedback

The shared feedback widget from [kipergil.github.io/feedback](https://github.com/kipergil/kipergil.github.io/tree/master/feedback) is loaded on the app and on public share pages (`data-app="SnapScoreCard"`). Messages go to the `feedback` collection in Directus (`https://directus-kips-u25134.vm.elestio.app`); read them in Data Studio under **Content → Feedback**, filtered on `app`.

- Open it from the round button in the bottom corner, the **Send feedback** link in the footer, or the guide's FAQ (`data-feedback-open`).
- On the Check and social steps the button is lifted above the pinned Continue / Download bar (`keepFeedbackClear` in `app.js`).
- The widget's Umami `feedback-sent` event is dropped by the `data-before-send` hook, so Umami still records page views only.
- Directus CORS already allows `*.vercel.app`; add a custom domain to `CORS_ORIGIN` if the app moves to one.

## Scans, accounts and payments

Reading a photo costs an AI call, so scans are metered (everything else — sample cards, editing, exports, images, links — stays free):

- **3 free scans per device.** The browser gets a signed device id from `/api/me` (`DEVICE_SECRET` signs it; only a hash is stored). A per-IP backstop (6 free scans a day) stops clearing site data from giving endless free scans.
- **Accounts with [Clerk](https://clerk.com)** (email code or email + password). Signing up adds **1 bonus scan**. The server checks Clerk session tokens against the instance's public keys (JWKS), so no Clerk secret key is needed. The session token carries an `email` claim (Clerk config `session.claims`).
- **Scan packs with Stripe Checkout** (GBP): Starter 20 scans £2.99, Club 60 £6.99, Season 200 £17.99. Scans never expire; all sales are final except where the law says otherwise.
- A failed read is always given back. Free scans are used before paid ones.

Data lives in Directus, folder **snapscorecard** (`scripts/directus-setup.mjs` creates it; safe to re-run):

| Collection | Holds |
|---|---|
| `snapscorecard_users` | one row per Clerk user: email, cached credit balance, sign-up bonus flag |
| `snapscorecard_devices` | free scans used per hashed device id |
| `snapscorecard_packages` | packs on sale, with live (`stripe_price_id`) and test (`stripe_test_price_id`) Stripe prices |
| `snapscorecard_ledger` | every credit change; the balance is `SUM(delta)`; the unique `ref` makes grants idempotent |
| `snapscorecard_orders` | Stripe Checkout sessions: pending → paid / expired / failed, `livemode` |
| `snapscorecard_ai_calls` | one row per read: free/credit/none; ok, rejected (not a supported scorecard) or failed; sport hint and detected sport, page count, match count, model, input/output tokens, duration, UK day. No photos, names or scores |
| `snapscorecard_events` | product events (paywall views and dismissals, checkout started/cancelled, sign-in prompts, sample opened, check done, exports, social image saved/shared, link created/updated/deleted, invites, discards) with sport, a short label and first-touch `utm_source`. Fixed labels only |

API: `GET /api/me` (allowance, balance, packs; `?session_id=` confirms a checkout), `POST /api/checkout` (signed in; returns the Stripe URL), `POST /api/stripe-webhook` (signature-checked; `checkout.session.*` events), `POST /api/events` (batch of up to 20 `{type, sport, detail}`; unknown types and free text are dropped; always `204`), and `POST /api/extract` now answers `402` with `code: sign_in | no_credits` when no scan is left.

Dashboards: `node scripts/directus-dashboards.mjs` (with `DIRECTUS_URL` and an admin `DIRECTUS_TOKEN`) builds two Directus Insights dashboards, **SnapScoreCard · AI reads** and **SnapScoreCard · Growth & revenue**. Re-running replaces their panels.

Environment variables (Vercel):

| Variable | Production | Preview |
|---|---|---|
| `DIRECTUS_URL`, `DIRECTUS_SERVICE_TOKEN` | service account limited to `snapscorecard_*` | same |
| `DEVICE_SECRET` | random secret | same |
| `CLERK_PUBLISHABLE_KEY` | `pk_live_…` (snapscorecard.xyz instance) | `pk_test_…` (development instance) |
| `STRIPE_SECRET_KEY` | live key (Ko-fi account) | same live key |
| `STRIPE_WEBHOOK_SECRET` | webhook endpoint secrets, comma-separated (live and test) | same |

Without `DIRECTUS_*`, `DEVICE_SECRET` and `CLERK_PUBLISHABLE_KEY` (e.g. `npm start` locally) metering is off and scans are unlimited, as before. Without `STRIPE_SECRET_KEY` the packs show "Coming soon". The key prefix (`sk_test_`/`rk_test_` or live) decides which price ids are used; when a pack has no Stripe Price for that mode, Checkout charges its `price_minor`/`currency` from Directus directly. Paid orders are credited by the webhook, by the return page, and — as a safety net — on the buyer's next visit (`reconcileOrders`, pending orders from the last 24 hours).

## Light and dark theme

All colours are CSS variables. The app follows the system theme by default. The button in the top bar cycles **System → Light → Dark**, and the choice is remembered on the device and applied before first paint, so there is no flash. Public share pages use the same theme and toggle. Social images keep their own colour presets, since they are posted elsewhere.

## Public share links

Use **Share → Create public link** on any scorecard to create an unlisted public page at `/s/<id>`. The page shows:

- the result, your message, the full match table and notes
- the social image, which visitors can view and download in post, square or story size
- the original photo
- PDF, CSV, text and Word downloads

![Public share page](docs/share-page.png)

The page is rendered on the server with Open Graph tags, so WhatsApp, iMessage, Facebook and X show a preview image (a square version of your social card), the title and the score.

- **Unlisted, not searchable.** Each id is 10 random characters, and pages send `noindex`.
- **Owner-only edits.** Creating a link returns a secret token. It is kept in the browser's IndexedDB, and the server stores only its SHA-256 hash. The token is needed to **update** the link after edits (the button changes to "Update link" when you've made changes) or to **stop sharing**, which deletes everything stored for that link.
- **Storage.** The local server saves shares to `./data/shares` (change with `SHARE_DIR`). On Vercel, create a Blob store (Storage → Blob) and connect it to the project, which sets `BLOB_READ_WRITE_TOKEN`. Without it, sharing returns a clear "not set up" error.
- **Limits.** Server-side checks cap image and data size, only JPEG images are accepted, and all text is escaped on the share page. A simple per-IP rate limit applies (20 links and 30 extractions per hour). On serverless hosts it is counted per instance, so it only slows abuse down rather than stopping it.
- Set `PUBLIC_URL` (for example `https://scores.example.com`) if links should use a fixed domain instead of the request's host.

## How it works

```
Browser (public/)                          Server (server.js or api/extract.js)
───────────────────────────────            ─────────────────────────────────────
pick / drop / paste / camera
  → downscale to ≤2000px JPEG  ──POST /api/extract──▶  lib/extract.js
                                                       Claude vision + JSON schema
  ◀───────────── structured scorecard JSON ───────────
editable review table (+ "double-check" flags)
  → exports (jsPDF, CSV, .doc, .md, .txt, .json)
  → <canvas> social card → JPEG download (quality 0.92) / Web Share
history in IndexedDB (photo + data + social settings + share token)
  → "Share link"  ──POST/PUT/DELETE /api/share──▶  lib/shares.js → lib/storage.js
                                                  (filesystem or Vercel Blob)
visitors ─────────────── GET /s/<id> ──────────▶  lib/sharePage.js (OG tags + page)
```

| Path | Role |
|---|---|
| `lib/extract.js` | Claude call: system prompt, strict JSON schema, error mapping |
| `lib/router.js` | All API and share-page routes, used by both the local server and Vercel |
| `lib/shares.js` | Create, update and delete share links, validation, owner tokens |
| `lib/storage.js` | Storage backends: local filesystem or Vercel Blob |
| `lib/sharePage.js` | Server-rendered public page with Open Graph tags |
| `server.js` | Local server with no extra dependencies |
| `api/` | Thin Vercel function wrappers around `lib/router.js` |
| `public/share.js` | Client code for the share page: live social image, downloads |
| `public/app.js` | UI controller: upload, routing, editor, actions |
| `public/js/social.js` | Canvas renderer for the Instagram card (5 themes, 3 sizes, auto-fit) |
| `public/js/exporters.js` | PDF / Word / CSV / TXT / MD / JSON |
| `public/js/model.js` | Data normalisation, totals recalculation, formatting helpers |
| `public/js/sports.js` | Per-sport labels, scoring rules, validation and formatting |
| `public/js/theme.js` | Light/dark/system theme toggle |
| `public/js/store.js` | IndexedDB history |

### The extraction contract

Claude is asked for JSON that must match a schema, enforced by structured outputs (`output_config.format`). The schema covers:
the sport and how confident Claude is about it, the pickleball game target, title, competition, date, venue, format (singles/doubles/team), home and away teams, the overall score, a list of
matches (players, every game's points, games won, winner), notes, and **`uncertain_fields`**. That last field lists values
the model couldn't read clearly. The UI shows them in a "Double-check these" box, so nothing the model guessed reaches a PDF unnoticed.

Model: `claude-sonnet-5-5` at `low` effort, with server-side refusal fallback turned on. In a timing test on the sample cards and a tournament sheet it read every score correctly, like `claude-opus-5-5` at `medium`, about 40% faster on a full league sheet and at half the cost. Override with `CLAUDE_MODEL`, `CLAUDE_EFFORT` (`low` / `medium` / `high`) and `CLAUDE_SPEED=fast` (fast mode, where the model supports it, at a higher price).

## Deploying

- **Vercel**: import the repo and set `ANTHROPIC_API_KEY` in Project → Settings → Environment Variables. To enable share links, also create a Blob store and connect it to the project. `vercel.json` serves `public/` and rewrites `/s/:id` to the share-page function. The client compresses images to well under Vercel's 4.5 MB body limit.
- **Any Node host** (Render, Fly, Railway, a VPS): run `npm start` with `PORT` and `ANTHROPIC_API_KEY` set.

## Design notes and recommendations

These are the decisions behind the build, with suggestions for what to do next.

1. **Keep the API key on a server.** A purely static page would mean shipping your key to every visitor. One small endpoint keeps it secret and costs almost nothing to host.
2. **Let people review before exporting.** Handwritten scores are hard to read: a 6 can look like a 0, and a 1 like a 7. So the app always shows an editable table first, flags uncertain cells, and has **Recalculate totals** to rebuild games won, winners and the overall score from the points.
3. **Downscale in the browser.** Phone photos are 4–12 MB. Resizing to 2000px JPEG before upload makes requests faster and cheaper, and the result is still easy for the model to read.
4. **Draw the social image on a canvas, not with a screenshot library.** Drawing directly gives pixel-exact 1080×1350 output, real fonts and no CORS problems. The layout fits itself to the content: up to about 10 rubbers for team matches, or game-by-game chips for a single match. With **Show game-by-game scores** ticked, team cards become a scoreboard grid: each row has the players, the match result and aligned G1…G5 (or S1…S3) columns, with games won by the match winner bright and the others dimmed.
5. **Use the Web Share API on mobile.** On iOS and Android, "Share…" passes the image straight to the Instagram app. On desktop it falls back to a download.
6. **Store history on the device first.** IndexedDB gives the imgur-style gallery with no accounts and no storage costs.

**Ideas for later:**
- *League mode*: save the same team names over time and build season tables and player win rates from the uploaded scorecards.
- *Club branding*: let users upload a club logo and colours for the social card.
- *Multi-page scorecards*: accept several photos for one match.
- *Shared rate limiting* (for example Upstash Redis) before going public, so the limits hold across serverless instances and nobody can run up your API bill.
- *Link expiry*: an optional "delete after 30 days" setting for share links.
