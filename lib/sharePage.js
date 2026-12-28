// Server-rendered public page for a shared scorecard (/s/<id>).
// Rendered on the server so link previews (WhatsApp, Facebook, X, iMessage) get Open Graph tags.
import { displayTitle, metaLine, resultString, sideLabels, sides } from "../public/js/model.js";
import { sportOf, unitWinner } from "../public/js/sports.js";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const abs = (url, origin) => (/^https?:\/\//.test(url) ? url : origin + url);

// Doubles pairs ("A / B") show one partner per line in the score header.
const sideHtml = (name) => {
  const partners = String(name).split(/\s*\/\s*/).filter(Boolean);
  return partners.length === 2 ? `${esc(partners[0])} /<br>${esc(partners[1])}` : esc(name);
};

const head = (title, extra = "") => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="theme-color" content="#0b1a2e" />
  <script>try{var t=localStorage.getItem("rallysheet.theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,600;12..96,800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/styles.css" />
  <!-- Umami: page views only. Share-page titles contain team/player names, so the hook replaces the
       title and masks the share id before anything is sent. -->
  <script>function rallysheetUmami(type, p) { if (p && p.name) return false; var u = String(p.url || ""); return Object.assign({}, p, { title: "SnapScoreCard", url: u.indexOf("/s/") === 0 ? "/s/:id" : u }); }</script>
  <script async src="https://umami-kips-u25134.vm.elestio.app/script.js" data-website-id="c4026c4d-736a-468d-b48f-1e8fe5997ff5" data-domains="www.snapscorecard.xyz,snapscorecard.xyz" data-exclude-hash="true" data-before-send="rallysheetUmami"></script>
  <script defer src="https://kipergil.github.io/feedback/feedback.js?v=1" data-endpoint="https://directus-kips-u25134.vm.elestio.app" data-app="SnapScoreCard"></script>
${extra}</head>`;

const topbar = `<header class="topbar">
    <a class="brand" href="/" aria-label="SnapScoreCard home">
      <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="13" cy="13" r="10" fill="currentColor"/><rect x="19" y="20" width="4" height="10" rx="2" transform="rotate(-45 21 25)" fill="currentColor"/><circle cx="26" cy="7" r="3.2" fill="var(--ball)"/></svg>
      <span>SnapScore<b>Card</b></span>
    </a>
    <nav><a class="btn btn-small" href="/">Read your own scorecard</a><button class="theme-btn" id="themeToggle" type="button" aria-label="Theme"></button></nav>
  </header>`;

const footer = `<footer class="site-footer">
    <div class="sf-inner">
      <div class="sf-brand">
        <span>SnapScore<b>Card</b></span>
        <span class="muted">Scorecards for table tennis, padel &amp; pickleball.</span>
      </div>
      <nav class="sf-links" aria-label="Footer">
        <a class="link" href="/">Read your own scorecard</a>
        <a class="link" href="/#/help">How to use</a>
        <a class="link" href="/for/">Who it's for</a>
        <a class="link" href="/tools.html">More table tennis tools</a>
        <button class="link" type="button" data-feedback-open>Send feedback</button>
      </nav>
      <a class="btn btn-small kofi-btn" href="https://ko-fi.com/kipergil" target="_blank" rel="noopener">☕ Buy me a coffee</a>
    </div>
  </footer>`;

export function renderSharePage(record, origin) {
  const d = record.data;
  const s = sides(d);
  const title = record.social?.title || displayTitle(d);
  const sport = sportOf(d);
  const meta = [sport.label, metaLine(d)].filter(Boolean).join(" · ");
  // Tournament results have no two sides: summarise by the number of matches instead.
  const summary = s
    ? `${s.home} ${s.homeScore ?? "–"}–${s.awayScore ?? "–"} ${s.away}`
    : `${d.matches.length} ${d.matches.length === 1 ? "match" : "matches"}`;
  const [sideA, sideB] = sideLabels(d);
  const description = [summary, meta, record.social?.message].filter(Boolean).join(" · ");
  const url = `${origin}/s/${record.id}`;
  const og = abs(record.ogUrl, origin);
  const photo = abs(record.photoUrl, origin);

  // "Results" tab: one row per match (label, players, result).
  const rows = d.matches
    .map(
      (m, i) => `<tr>
        <td class="lbl">${esc(m.label || i + 1)}</td>
        <td class="${m.winner === "home" ? "w" : ""}">${esc(m.home_player)}</td>
        <td class="res">${esc(resultString(m) || "v")}</td>
        <td class="${m.winner === "away" ? "w" : ""}">${esc(m.away_player)}</td>
      </tr>`
    )
    .join("");

  // "Scores" tab: a scoreboard per match. Players stacked (home over away), then one
  // column per game/set with the two scores stacked; the winner of each game is bold.
  const filled = (g) => g && g.home !== null && g.home !== undefined && g.away !== null && g.away !== undefined;
  const nUnits = Math.max(1, ...d.matches.map((m) => {
    let n = 0;
    (m.games || []).forEach((g, i) => { if (filled(g)) n = i + 1; });
    return n;
  }));
  const unitCell = (g) => {
    if (!filled(g)) return `<td class="u empty"><span>&nbsp;</span><span>&nbsp;</span></td>`;
    const w = unitWinner(g);
    const tb = g.tiebreak !== null && g.tiebreak !== undefined && g.tiebreak !== "" ? `<sup>${esc(g.tiebreak)}</sup>` : "";
    return `<td class="u"><span class="${w === "home" ? "gw" : ""}">${esc(g.home)}${w === "away" ? tb : ""}</span><span class="${w === "away" ? "gw" : ""}">${esc(g.away)}${w === "home" ? tb : ""}</span></td>`;
  };
  const scoreRows = d.matches
    .map((m, i) => {
      const cells = Array.from({ length: nUnits }, (_, k) => unitCell((m.games || [])[k])).join("");
      const res = resultString(m) || "";
      const [hw, aw] = res.split(/[–-]/);
      return `<tr>
        <td class="pl"><span class="lbl">${esc(m.label || i + 1)}</span><span class="${m.winner === "home" ? "w" : ""}">${esc(m.home_player)}</span><span class="${m.winner === "away" ? "w" : ""}">${esc(m.away_player)}</span></td>
        ${cells}
        <td class="u tot"><span class="${m.winner === "home" ? "gw" : ""}">${esc(hw ?? "")}</span><span class="${m.winner === "away" ? "gw" : ""}">${esc(aw ?? "")}</span></td>
      </tr>`;
    })
    .join("");
  const unitHeads = Array.from({ length: nUnits }, (_, k) => `<th class="u">${esc(sport.abbr)}${k + 1}</th>`).join("");

  // Embedded for share.js (social image + exports). "<" is escaped so the JSON can't close the script tag.
  const payload = JSON.stringify({ id: record.id, data: d, social: record.social, photoUrl: photo, url }).replace(/</g, "\\u003c");

  const ogTags = `  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${esc(url)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="SnapScoreCard" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${esc(og)}" />
  <meta property="og:image:width" content="1080" />
  <meta property="og:image:height" content="1080" />
  <meta property="og:image:alt" content="${esc(summary)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="robots" content="noindex" />
`;

  return `${head(`${title} · SnapScoreCard`, ogTags)}
<body class="share-page">
  ${topbar}
  <main>
    <div class="ws-head">
      <div>
        <p class="eyebrow">${esc(meta || "Shared scorecard")}</p>
        <h1 class="share-title">${esc(title)}</h1>
      </div>
    </div>

    <div class="share-grid">
      <div class="share-main">
        <section class="card share-result" aria-label="Result">
          ${s ? `<div class="share-score">
            <span class="team${(s.homeScore ?? 0) > (s.awayScore ?? 0) ? " win" : ""}">${sideHtml(s.home)}</span>
            <span class="num num-home">${esc(s.homeScore ?? "–")}</span>
            <span class="dash">–</span>
            <span class="num num-away">${esc(s.awayScore ?? "–")}</span>
            <span class="team right${(s.awayScore ?? 0) > (s.homeScore ?? 0) ? " win" : ""}">${sideHtml(s.away)}</span>
          </div>` : ""}
          ${record.social?.message ? `<blockquote class="share-msg">${esc(record.social.message)}</blockquote>` : ""}
          ${
            d.matches.length
              ? `<div class="share-tabs" role="tablist" aria-label="Match view">
            <button class="share-tab active" role="tab" id="tabResults" aria-selected="true" aria-controls="panelResults" data-tab="results">Results</button>
            <button class="share-tab" role="tab" id="tabScores" aria-selected="false" aria-controls="panelScores" data-tab="scores" tabindex="-1">${esc(sport.units === "Sets" ? "Set scores" : "Game scores")}</button>
          </div>
          <div class="share-panel" role="tabpanel" id="panelResults" aria-labelledby="tabResults">
            <table class="share-table">
              <thead><tr><th class="lbl">Match</th><th>${sideA}</th><th class="res"></th><th>${sideB}</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
          <div class="share-panel" role="tabpanel" id="panelScores" aria-labelledby="tabScores" hidden>
            <table class="score-board">
              <thead><tr><th class="pl">Players</th>${unitHeads}<th class="u tot">${esc(sport.abbr === "S" ? "Sets" : "Won")}</th></tr></thead>
              <tbody>${scoreRows}</tbody>
            </table>
          </div>`
              : ""
          }
          ${d.notes ? `<p class="share-notes"><b>Notes:</b> ${esc(d.notes)}</p>` : ""}
        </section>

        <div class="ws-actions">
          <section class="card action-card" aria-labelledby="dlTitle">
            <div class="ac-head">
              <span class="ac-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
              <div><h3 id="dlTitle">Download</h3><p class="muted">Save a copy to this device.</p></div>
            </div>
            <p class="ac-label">Social image</p>
            <button class="exp exp-wide" data-action="downloadImage"><b>Image (JPG)</b><span id="dlImgSize">Post 4:5 · 1080 × 1350</span></button>
            <p class="ac-label">Documents</p>
            <div class="export-grid share-export-grid">
              <button class="exp" data-export="pdf"><b>PDF</b><span>Print-ready</span></button>
              <button class="exp" data-export="doc"><b>Word</b><span>.doc</span></button>
              <button class="exp" data-export="csv"><b>CSV</b><span>Spreadsheets</span></button>
            </div>
          </section>

          <section class="card action-card" aria-labelledby="shTitle">
            <div class="ac-head">
              <span class="ac-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></span>
              <div><h3 id="shTitle">Share</h3><p class="muted">Pass this result on.</p></div>
            </div>
            <p class="ac-label">This page</p>
            <div class="sd-url">
              <input id="shareUrl" readonly value="${esc(url)}" aria-label="Link to this page" />
              <button class="btn btn-small" data-action="copyLink">Copy</button>
            </div>
            <div class="row-gap">
              <a class="btn btn-ghost btn-small" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}">WhatsApp</a>
              <button class="btn btn-ghost btn-small" data-action="nativeShare" hidden>More…</button>
            </div>
            <p class="ac-label">Post the image</p>
            <p class="ac-text">Send the social image straight to Instagram, WhatsApp or another app.</p>
            <button class="btn btn-ghost" data-action="shareImage">Share image…</button>
          </section>
        </div>
      </div>

      <aside class="share-side">
        <section class="card share-image-card" aria-labelledby="imgTitle">
          <div class="card-head">
            <h3 id="imgTitle">Social image</h3>
            <div class="seg seg-compact" role="radiogroup" aria-label="Size">
              <button class="seg-btn" data-size="post">Post</button>
              <button class="seg-btn" data-size="square">Square</button>
              <button class="seg-btn" data-size="story">Story</button>
            </div>
          </div>
          <div class="canvas-stage share-stage">
            <img id="ogFallback" src="${esc(og)}" alt="Result card" />
            <canvas id="socialCanvas" width="1080" height="1350" hidden aria-label="Result card"></canvas>
          </div>
        </section>
        <section class="card share-photo-card" aria-labelledby="photoTitle">
          <div class="card-head"><h3 id="photoTitle">Original scorecard</h3><a class="link" href="${esc(photo)}" target="_blank" rel="noopener">Full size</a></div>
          <a class="share-photo" href="${esc(photo)}" target="_blank" rel="noopener"><img src="${esc(photo)}" alt="Original scorecard photo" loading="lazy" /></a>
        </section>
      </aside>
    </div>
    <p class="share-foot muted">Shared ${esc(new Date(record.updated || record.created).toUTCString().slice(5, 16))} with SnapScoreCard. <a class="link" href="/">Turn your own scorecard into a post →</a></p>
  </main>
  ${footer}
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <script id="share-data" type="application/json">${payload}</script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js" defer></script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js" defer></script>
  <script type="module" src="/share.js"></script>
</body>
</html>`;
}

export function renderNotFound() {
  return `${head("Link not found · SnapScoreCard", '  <meta name="robots" content="noindex" />\n')}
<body>
  ${topbar}
  <main class="share-missing">
    <p class="eyebrow">404</p>
    <h1>This scorecard isn't here.</h1>
    <p class="lede">The link may be mistyped, or the owner stopped sharing it.</p>
    <p><a class="btn" href="/">Upload a scorecard</a></p>
  </main>
  ${footer}
  <script type="module">import { initThemeToggle } from "/js/theme.js"; initThemeToggle(document.getElementById("themeToggle"));</script>
</body>
</html>`;
}
