// Server-rendered public page for a shared scorecard (/s/<id>).
// Rendered on the server so link previews (WhatsApp, Facebook, X, iMessage) get Open Graph tags.
import { displayTitle, gameString, metaLine, resultString, sides } from "../public/js/model.js";
import { sportOf } from "../public/js/sports.js";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const abs = (url, origin) => (/^https?:\/\//.test(url) ? url : origin + url);

const head = (title, extra = "") => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="theme-color" content="#0b1a2e" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,600;12..96,800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/styles.css" />
${extra}</head>`;

const topbar = `<header class="topbar">
    <a class="brand" href="/" aria-label="RallySheet home">
      <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="13" cy="13" r="10" fill="currentColor"/><rect x="19" y="20" width="4" height="10" rx="2" transform="rotate(-45 21 25)" fill="currentColor"/><circle cx="26" cy="7" r="3.2" fill="var(--ball)"/></svg>
      <span>Rally<b>Sheet</b></span>
    </a>
    <nav><a class="btn btn-small" href="/">Read your own scorecard</a></nav>
  </header>`;

export function renderSharePage(record, origin) {
  const d = record.data;
  const s = sides(d);
  const title = record.social?.title || displayTitle(d);
  const sport = sportOf(d);
  const meta = [sport.label, metaLine(d)].filter(Boolean).join(" · ");
  const score = `${s.homeScore ?? "–"}–${s.awayScore ?? "–"}`;
  const description = [`${s.home} ${score} ${s.away}`, meta, record.social?.message].filter(Boolean).join(" · ");
  const url = `${origin}/s/${record.id}`;
  const og = abs(record.ogUrl, origin);
  const photo = abs(record.photoUrl, origin);

  const rows = d.matches
    .map(
      (m, i) => `<tr>
        <td class="muted">${esc(m.label || i + 1)}</td>
        <td class="${m.winner === "home" ? "w" : ""}">${esc(m.home_player)}</td>
        <td class="res">${esc(resultString(m) || "v")}</td>
        <td class="${m.winner === "away" ? "w" : ""}">${esc(m.away_player)}</td>
        <td class="games">${esc(gameString(m, "-", sport.id))}</td>
      </tr>`
    )
    .join("");

  // Embedded for share.js (social image + exports). "<" is escaped so the JSON can't close the script tag.
  const payload = JSON.stringify({ id: record.id, data: d, social: record.social, photoUrl: photo, url }).replace(/</g, "\\u003c");

  const ogTags = `  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${esc(url)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="RallySheet" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${esc(og)}" />
  <meta property="og:image:width" content="1080" />
  <meta property="og:image:height" content="1080" />
  <meta property="og:image:alt" content="${esc(`${s.home} ${score} ${s.away}`)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="robots" content="noindex" />
`;

  return `${head(`${title} · RallySheet`, ogTags)}
<body class="share-page">
  ${topbar}
  <main>
    <div class="ws-head">
      <div>
        <p class="eyebrow">${esc(meta || "Shared scorecard")}</p>
        <h1 class="share-title">${esc(title)}</h1>
      </div>
      <div class="row-gap">
        <button class="btn btn-ghost btn-small" data-action="copyLink">Copy link</button>
        <button class="btn btn-small" data-action="nativeShare" hidden>Share…</button>
      </div>
    </div>

    <div class="share-grid">
      <section class="card share-result">
        <div class="share-score">
          <span class="team${(s.homeScore ?? 0) > (s.awayScore ?? 0) ? " win" : ""}">${esc(s.home)}</span>
          <span class="num num-home">${esc(s.homeScore ?? "–")}</span>
          <span class="dash">–</span>
          <span class="num num-away">${esc(s.awayScore ?? "–")}</span>
          <span class="team right${(s.awayScore ?? 0) > (s.homeScore ?? 0) ? " win" : ""}">${esc(s.away)}</span>
        </div>
        ${record.social?.message ? `<blockquote class="share-msg">${esc(record.social.message)}</blockquote>` : ""}
        ${
          d.matches.length
            ? `<div class="table-wrap"><table class="share-table">
          <thead><tr><th>Match</th><th>Home</th><th></th><th>Away</th><th>${esc(sport.units)}</th></tr></thead>
          <tbody>${rows}</tbody></table></div>`
            : ""
        }
        ${d.notes ? `<p class="share-notes"><b>Notes:</b> ${esc(d.notes)}</p>` : ""}
        <div class="share-exports">
          <span class="muted">Download</span>
          <button class="exp-chip" data-export="pdf">PDF</button>
          <button class="exp-chip" data-export="csv">CSV</button>
          <button class="exp-chip" data-export="txt">Text</button>
          <button class="exp-chip" data-export="doc">Word</button>
        </div>
      </section>

      <aside class="share-side">
        <div class="canvas-stage share-stage">
          <img id="ogFallback" src="${esc(og)}" alt="Result card" />
          <canvas id="socialCanvas" width="1080" height="1350" hidden aria-label="Result card"></canvas>
        </div>
        <div class="row-gap share-img-actions">
          <div class="seg" role="radiogroup" aria-label="Size">
            <button class="seg-btn" data-size="post">Post</button>
            <button class="seg-btn" data-size="square">Square</button>
            <button class="seg-btn" data-size="story">Story</button>
          </div>
          <button class="btn btn-small" data-action="downloadImage">Download image</button>
        </div>
        <figure class="share-photo">
          <a href="${esc(photo)}" target="_blank" rel="noopener"><img src="${esc(photo)}" alt="Original scorecard photo" loading="lazy" /></a>
          <figcaption>Original scorecard photo</figcaption>
        </figure>
      </aside>
    </div>
    <p class="share-foot muted">Shared ${esc(new Date(record.updated || record.created).toUTCString().slice(5, 16))} with RallySheet. <a class="link" href="/">Turn your own scorecard into a post →</a></p>
  </main>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <script id="share-data" type="application/json">${payload}</script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js" defer></script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js" defer></script>
  <script type="module" src="/share.js"></script>
</body>
</html>`;
}

export function renderNotFound() {
  return `${head("Link not found · RallySheet", '  <meta name="robots" content="noindex" />\n')}
<body>
  ${topbar}
  <main class="share-missing">
    <p class="eyebrow">404</p>
    <h1>This scorecard isn't here.</h1>
    <p class="lede">The link may be mistyped, or the owner stopped sharing it.</p>
    <p><a class="btn" href="/">Upload a scorecard</a></p>
  </main>
</body>
</html>`;
}
