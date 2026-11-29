# RallySheet: table tennis scorecard reader

Upload a photo of a table tennis scorecard. RallySheet reads it with Claude's vision model and gives you:

1. **A digital copy** you can check and edit, then export as **PDF, Word (.doc), CSV, plain text, Markdown or JSON**.
2. **A result image ready for social media** (Instagram post 4:5, square 1:1 or story 9:16, all 1080px wide). You can change the headline, message, hashtags and theme, and choose whether to show the photo.

It handles uploads the way imgur does: drag and drop, paste with Ctrl+V, or use the phone camera. Every scorecard is saved on your device with its own link (`#/card/<id>`).

| Digital copy | Social post |
|---|---|
| ![Digital copy](docs/digital-copy.png) | ![Social post](docs/social-post.png) |

## Quick start

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...   # your Claude API key
npm start                              # http://localhost:3000
```

**Try a sample card** works without an API key, so you can try the whole interface first.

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
  → <canvas> social card → PNG download / Web Share
history in IndexedDB (photo + data + social settings)
```

| Path | Role |
|---|---|
| `lib/extract.js` | Claude call: system prompt, strict JSON schema, error mapping |
| `server.js` | Local server with no extra dependencies: static files plus `/api/extract` |
| `api/extract.js` | The same endpoint as a Vercel serverless function |
| `public/app.js` | UI controller: upload, routing, editor, actions |
| `public/js/social.js` | Canvas renderer for the Instagram card (5 themes, 3 sizes, auto-fit) |
| `public/js/exporters.js` | PDF / Word / CSV / TXT / MD / JSON |
| `public/js/model.js` | Data normalisation, totals recalculation, formatting helpers |
| `public/js/store.js` | IndexedDB history |

### The extraction contract

Claude is asked for JSON that must match a schema, enforced by structured outputs (`output_config.format`). The schema covers:
title, competition, date, venue, format (singles/doubles/team), home and away teams, the overall score, a list of
matches (players, every game's points, games won, winner), notes, and **`uncertain_fields`**. That last field lists values
the model couldn't read clearly. The UI shows them in a "Double-check these" box, so nothing the model guessed reaches a PDF unnoticed.

Model: `claude-opus-5-5` at `medium` effort, with server-side refusal fallback turned on. To use a different model, set `CLAUDE_MODEL`.

## Deploying

- **Vercel**: import the repo and set `ANTHROPIC_API_KEY` in Project → Settings → Environment Variables. `vercel.json` serves `public/`, and `api/extract.js` becomes the function. The client compresses images to well under Vercel's 4.5 MB body limit.
- **Any Node host** (Render, Fly, Railway, a VPS): run `npm start` with `PORT` and `ANTHROPIC_API_KEY` set.

## Design notes and recommendations

These are the decisions behind the build, with suggestions for what to do next.

1. **Keep the API key on a server.** A purely static page would mean shipping your key to every visitor. One small endpoint keeps it secret and costs almost nothing to host.
2. **Let people review before exporting.** Handwritten scores are hard to read: a 6 can look like a 0, and a 1 like a 7. So the app always shows an editable table first, flags uncertain cells, and has **Recalculate totals** to rebuild games won, winners and the overall score from the points.
3. **Downscale in the browser.** Phone photos are 4–12 MB. Resizing to 2000px JPEG before upload makes requests faster and cheaper, and the result is still easy for the model to read.
4. **Draw the social image on a canvas, not with a screenshot library.** Drawing directly gives pixel-exact 1080×1350 output, real fonts and no CORS problems. The layout fits itself to the content: up to about 10 rubbers for team matches, or game-by-game chips for a single match.
5. **Use the Web Share API on mobile.** On iOS and Android, "Share…" passes the PNG straight to the Instagram app. On desktop it falls back to a download.
6. **Store history on the device first.** IndexedDB gives the imgur-style gallery with no accounts and no storage costs.

**Ideas for later:**
- *Public share links* (a true imgur clone): store the image and JSON in object storage (S3/R2/Supabase) and serve `/s/<id>` with Open Graph tags so links preview nicely in WhatsApp and Facebook.
- *League mode*: save the same team names over time and build season tables and player win rates from the uploaded sheets.
- *Club branding*: let users upload a club logo and colours for the social card.
- *Multi-page sheets*: accept several photos for one match.
- *Rate limiting* on `/api/extract` before going public (for example Vercel KV or Upstash), so nobody can run up your API bill.
