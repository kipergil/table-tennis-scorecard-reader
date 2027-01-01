// Generates the "who it's for" pages (public/for/*.html), robots.txt and sitemap.xml.
// Run after editing the content below:  node scripts/usecase-pages.mjs
// Times are typical estimates for doing each step by hand; the pages say so.
import { execFileSync } from "node:child_process";
import { SPORTS as SHEET_SPORTS, PAPERS, pdfPath, previewPath } from "./score-sheets-data.mjs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const ORIGIN = "https://www.snapscorecard.xyz";

const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const round5 = (m) => Math.round(m / 5) * 5;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);

// Scan packs as sold today (Directus snapscorecard_packages). The pages also refresh prices
// from /api/me when they load, so a price change there shows up without regenerating.
const PACKS = [
  { code: "starter", name: "Starter", scans: 20, price: 299, fit: "A captain's home season", slug: "captains" },
  { code: "club", name: "Club", scans: 60, price: 699, badge: "Popular", fit: "One tournament day", slug: "tournaments" },
  { code: "season", name: "Season", scans: 200, price: 1799, badge: "Best value", fit: "A whole club, all season", slug: "clubs" },
];
const gbp = (minor) => `£${(minor / 100).toFixed(2)}`;
const perScan = (minor, scans) => { const p = minor / scans; return p < 100 ? `${Math.round(p)}p per scan` : `${gbp(Math.round(p))} per scan`; };

// Other table tennis sites by the same maker, shown on /tools.html (same order as TT Bench's tools page).
const ALL_TOOLS = "https://kipergil.github.io/tools/";
const TOOLS = [
  { featured: true, badge: "Start here", name: "Table Tennis Tools", img: "table-tennis-tools", url: "https://table-tennis-tools.vercel.app/", desc: "The home page for all these table tennis apps, from scorecards to umpiring to gear, in one place." },
  { badge: "Gear", name: "TT Bench", img: "tt-bench", url: "https://table-tennis-bench.vercel.app/", desc: "Search, filter and compare rubbers, blades, bats, tables, balls and robots, with photos, review videos and places to buy." },
  { badge: "Umpiring", name: "TT Scoreboard", img: "tt-scoreboard", url: "https://table-tennis-scoreboard-zeta.vercel.app/", desc: "A digital scoreboard for umpires that works offline: score, serving order, timers, cards and the full match history." },
  { badge: "Umpiring", name: "TT Umpire Study", img: "tt-umpire-study", url: "https://table-tennis-umpire-study.vercel.app/", desc: "Learn the ITTF laws like an umpire, with daily flashcards that repeat what you miss, practice tests and a doubles serving-order trainer." },
  { badge: "Tournaments", name: "Tournament desk", img: "tournament-desk", url: "https://tt-batts-tournament.vercel.app/", desc: "Run a tournament from one laptop: entries, draws, check-in, scores, knockouts, prizes and printouts." },
  { badge: "Training", name: "Table Tennis Camps", img: "table-tennis-camps", url: "https://www.tabletenniscamps.com/", desc: "Table tennis camps around the world, refreshed every week: holiday, adult, high-performance and residential." },
  { badge: "Places to play", name: "TT Venues", img: "tt-venues", url: "https://maps.app.goo.gl/BXR7gQ7UMRn5Qdc67", host: "Google Maps list", open: "Open map", desc: "36 table tennis clubs, centres and ping-pong bars around the UK, mostly in and around London, on a shared Google Maps list." },
  { badge: "Directory", name: "Awesome Table Tennis", img: "awesome-table-tennis", url: "https://awesome-table-tennis.vercel.app/", desc: "A hand-picked directory of table tennis creators, pro players, courses, gear reviews, communities and places to play." },
  { badge: "Places to play", name: "Masa Tenisi Türkiye", tag: "Türkçe", img: "masatenisi-turkiye", url: "https://masatenisi-turkiye.vercel.app/", desc: "Where to play in Turkey: clubs, halls, council facilities, cafés and coaches across all 81 provinces, with a map." },
];

const PERSONAS = [
  {
    slug: "clubs",
    nav: "Clubs",
    pack: "season",
    title: "SnapScoreCard for clubs",
    metaTitle: "League Results Online in Minutes: SnapScoreCard for Clubs",
    description: "Club secretaries: turn every team's paper scorecard into a checked result, a social post and a shareable link in about 5 minutes per fixture.",
    eyebrow: "For club owners & secretaries",
    h1: "Every team's result posted the same evening, without the Sunday-night typing",
    lede: "You run several teams across table tennis, padel or pickleball leagues. The results arrive as photos of paper cards in five WhatsApp chats, and turning them into something members and sponsors see takes hours every week. SnapScoreCard does the typing, the graphic and the link for you.",
    stat: { value: "~90 h", label: "saved per season for a 6-team club (estimate below)" },
    pains: [
      ["Results arrive in five different formats", "Photos in WhatsApp, a text from a captain, a card left on the bar. You chase and decode them before you can do anything."],
      ["Typing scores is slow and error-prone", "A 10-match league sheet is 40+ numbers. One slip and the league table, and the arguments, follow."],
      ["Your socials go quiet", "Making a decent results graphic takes 15 minutes per fixture, so most weeks it doesn't happen. Members and sponsors don't see the wins."],
    ],
    gains: [
      ["Snap, check, done", "Photograph the card (or a PDF of several pages). The AI reads every match and game score in about 10 seconds; you tap through to confirm, with anything hard to read flagged."],
      ["A post-ready result image", "An Instagram-sized result card with your teams, the score and every game, in light or dark, with the sport's icon. No design tool needed."],
      ["One link for everyone", "Send one public link to the team chat, the club website or the league secretary. It shows the result and full game-by-game scores on any phone."],
      ["Clean records", "Download a PDF with the original photo attached, or CSV for your spreadsheet. Every card stays in History on your device."],
    ],
    compare: {
      unit: "per fixture",
      rows: [
        ["Collect the result", 5, 0, "Captains send the snap or the link; nothing to decode"],
        ["Type the scores into a sheet or league site", 10, 2, "AI reads the card; you only check flagged scores"],
        ["Make a results graphic", 15, 1, "Result image generated from the card"],
        ["Share to chat, website and socials", 5, 2, "One link and one image"],
      ],
      scale: { label: "A 6-team club, one fixture a week each, over a 30-week season", fixtures: 180 },
    },
    table: [
      ["Time per fixture", "About 35 minutes", "About 5 minutes"],
      ["Score typos", "Common, found later", "Hard-to-read scores flagged before you save"],
      ["Results graphic", "Most weeks skipped", "Every fixture, in a tap"],
      ["Sharing", "Screenshots and retyped messages", "One public link with every game"],
      ["Records", "Scattered photos", "PDF with the original photo, CSV, History"],
      ["Who can do it", "Whoever knows the spreadsheet", "Any captain with a phone"],
    ],
    pricing: "A 6-team season is about 180 scans: one Season pack (200 scans, £17.99) covers it, roughly 10p per fixture. Editing, images, links and downloads are always free; only AI reads use scans, and a read that fails isn't charged.",
    tips: [
      "Ask captains to snap the card before they leave the venue, then share the link in the club chat.",
      "Post the result image the same evening; consistent posts help with members and sponsors.",
      "Keep the PDFs for the end-of-season awards and any league disputes.",
    ],
  },
  {
    slug: "tournaments",
    nav: "Tournaments",
    pack: "club",
    title: "SnapScoreCard for tournament organisers",
    metaTitle: "Tournament Results From Paper Match Cards | SnapScoreCard",
    description: "Tournament and event organisers: capture every match card as it is handed in, publish results the same day and post the final in seconds.",
    eyebrow: "For tournament & event organisers",
    h1: "Results captured as the cards come in, published before everyone has left",
    lede: "A one-day event means dozens of handwritten match cards and group sheets, umpires' scribbles, and an evening of typing afterwards. With SnapScoreCard you snap each card as it reaches the desk, and the results are ready to share when the final ends.",
    stat: { value: "~2.5 h", label: "saved after a 60-match event (estimate below)" },
    pains: [
      ["A pile of paper at the end of the day", "Group sheets and match cards stack up at the control desk; the real work starts when everyone else goes home."],
      ["Handwriting and disputes", "Reading tired umpires' writing is slow, and a misread score can change who goes through."],
      ["Results go out days later", "Players, clubs and the association wait for a spreadsheet or a website update."],
    ],
    gains: [
      ["Snap at the desk", "Photograph each card or group sheet as it's handed in; about 10 seconds to read and a few to check. Multi-page sheets read as one card for one scan."],
      ["Set up for tournaments", "Mark a card as Tournament / event results: no home–away team score, just each match with Player 1 / Player 2 (or pairs), rounds as labels. The AI usually spots it for you."],
      ["Live results links", "Share a public link per group or round with players and spectators while the event is still running."],
      ["Finals worth posting", "Instagram-ready images for the final and podium matches, with every game score."],
    ],
    compare: {
      unit: "for a 60-match event",
      rows: [
        ["Read and type every card", 120, 30, "Snapped through the day at the desk, about 30 s each"],
        ["Settle unreadable scores", 20, 5, "Unclear scores are flagged while players are still there"],
        ["Results post and graphic", 30, 2, "Final's result image in a tap"],
        ["Send results to players and the association", 20, 3, "Share links; PDF and CSV downloads"],
      ],
      scale: null,
    },
    table: [
      ["After-event admin", "About 3 hours", "About 40 minutes, mostly during the day"],
      ["When results are out", "Days later", "Same day, often live"],
      ["Misread scores", "Found after players have gone", "Flagged at the desk"],
      ["Format", "Typed spreadsheet", "Links, images, PDF with original photo, CSV"],
      ["Archive", "Box of paper", "Every card and photo kept digitally"],
    ],
    pricing: "A 60-match event is about 60 scans if every match has its own card: one Club pack (60 scans, £6.99), about 12p a match. A group sheet with several matches counts as one scan, so most events need fewer.",
    tips: [
      "Put one phone at the control desk and snap cards as they are returned.",
      "Use a separate public link per group so players can follow their own results.",
      "SnapScoreCard records results; it does not make draws or brackets, so keep your usual draw tool for that.",
    ],
  },
  {
    slug: "captains",
    nav: "Captains",
    pack: "starter",
    title: "SnapScoreCard for team captains",
    metaTitle: "Send the Match Result Fast: SnapScoreCard for Captains",
    description: "Team captains and players: snap the card after the match, send the result to the league secretary and the team chat, and post it, in about 2 minutes.",
    eyebrow: "For team captains & players",
    h1: "The result sent before you've packed your bag",
    lede: "As captain you're the one who photographs the card, texts the secretary, updates the team chat and, if there's energy left, posts something. SnapScoreCard turns that into one snap and two taps.",
    stat: { value: "~3 min", label: "from card to shared result, instead of ~20" },
    pains: [
      ["Three messages for one result", "League secretary, team chat, club page: each wants the result in a slightly different way."],
      ["Retyping on a phone", "Typing a full scorecard into a message after a long night is where mistakes happen."],
      ["Good wins go unseen", "Making a proper post takes too long, so the team's results never reach Instagram."],
    ],
    gains: [
      ["Snap it at the table", "The AI reads every game; you confirm and fix anything flagged."],
      ["Send one link", "Paste the public result link into WhatsApp or email: full scores, readable on any phone."],
      ["Post a result image", "A clean, sport-specific result card sized for Instagram posts and stories, with an optional message."],
      ["Free to start", "3 free scans on every device and 1 more when you create an account."],
    ],
    compare: {
      unit: "per match",
      rows: [
        ["Photograph and send the card", 3, 1, "Snap and confirm"],
        ["Type the result for the league and team chat", 7, 1, "Share one link"],
        ["Make a post for socials", 10, 1, "Result image in a tap"],
      ],
      scale: { label: "A season of 15 home matches", fixtures: 15 },
    },
    table: [
      ["Time per match", "About 20 minutes", "About 3 minutes"],
      ["Messages to write", "Three, each retyped", "One link"],
      ["Typos", "Easy to make on a phone", "Scores read from the card and flagged when unclear"],
      ["Social post", "Rarely", "Every match"],
    ],
    pricing: "Most captains start free (3 scans + 1 for signing up). A season of home matches fits in a Starter pack: 20 scans for £2.99, about 15p a match.",
    tips: [
      "Lay the card flat in good light and fill the frame; it reads faster and needs fewer fixes.",
      "Share the link in the team chat so everyone sees every game, not just the final score.",
    ],
  },
];

// Social, icon and manifest tags shared by every static page (also copied into public/index.html and terms.html).
export const SHARE_TAGS = (title, description) => `  <meta property="og:image" content="${ORIGIN}/og-image.jpg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="SnapScoreCard: snap the scorecard, share the result" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${ORIGIN}/og-image.jpg" />`;
const ICON_TAGS = `  <link rel="icon" href="/favicon.ico" sizes="32x32" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/site.webmanifest" />`;
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

// Visible breadcrumb trail plus matching BreadcrumbList markup. items: [[name, url], ...]; the last is the current page.
const crumbs = (items) => `<nav class="uc-crumbs" aria-label="Breadcrumb"><ol>${items.map(([n, u], i) =>
  i === items.length - 1 ? `<li aria-current="page">${esc(n)}</li>` : `<li><a href="${u.replace(ORIGIN, "") || "/"}">${esc(n)}</a></li>`).join("")}</ol></nav>
  ${jsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) })}`;
const HOME = ["SnapScoreCard", `${ORIGIN}/`];
const FOR = ["Who it's for", `${ORIGIN}/for/`];

const head = ({ title, description, url, ld }) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="SnapScoreCard" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${url}" />
${SHARE_TAGS(title, description)}
  <meta name="theme-color" content="#0b1a2e" />
  <script>try{var t=localStorage.getItem("rallysheet.theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>
${ICON_TAGS}
  <link rel="preload" href="/fonts/bricolage-latin.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="/styles.css" />
  ${ld ? jsonLd(ld) : ""}
  <!-- Umami: page views only; the hook drops custom events. -->
  <script>function snapUmami(type, p) { return p && p.name ? false : p; }</script>
  <script async src="https://umami-kips-u25134.vm.elestio.app/script.js" data-website-id="c4026c4d-736a-468d-b48f-1e8fe5997ff5" data-domains="www.snapscorecard.xyz,snapscorecard.xyz" data-exclude-hash="true" data-before-send="snapUmami"></script>
  <script defer src="https://kipergil.github.io/feedback/feedback.js?v=1" data-endpoint="https://directus-kips-u25134.vm.elestio.app" data-app="SnapScoreCard"></script>
</head>`;

const topbar = (active) => `<header class="topbar">
    <a class="brand" href="/" aria-label="SnapScoreCard home">
      <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="13" cy="13" r="10" fill="currentColor"/><rect x="19" y="20" width="4" height="10" rx="2" transform="rotate(-45 21 25)" fill="currentColor"/><circle cx="26" cy="7" r="3.2" fill="var(--ball)"/></svg>
      <span>SnapScore<b>Card</b></span>
    </a>
    <nav class="uc-topnav" aria-label="Who it's for">
      ${PERSONAS.map((p) => `<a href="/for/${p.slug}.html"${p.slug === active ? ' aria-current="page"' : ""}>${p.nav}</a>`).join("")}
      <a class="btn btn-small" href="/">Read a scorecard</a>
      <button class="theme-btn" id="themeToggle" type="button" aria-label="Theme"></button>
    </nav>
  </header>`;

export const FOOTER_LINKS = [
  ...PERSONAS.map((p) => `<a class="link" href="/for/${p.slug}.html">For ${p.nav.toLowerCase()}</a>`),
  `<a class="link" href="/score-sheets/">Free score sheets</a>`,
  `<a class="link" href="/guides/">Guides</a>`,
  `<a class="link" href="/tools.html">More table tennis tools</a>`,
  `<a class="link" href="${ALL_TOOLS}" target="_blank" rel="noopener">All my tools</a>`,
].join("\n        ");

const footer = `<footer class="site-footer">
    <div class="sf-inner">
      <div class="sf-brand">
        <span>SnapScore<b>Card</b></span>
        <span class="muted">Scorecards for table tennis, padel &amp; pickleball.</span>
      </div>
      <nav class="sf-links" aria-label="Footer">
        <a class="link" href="/">Read a scorecard</a>
        <a class="link" href="/#/help">How to use</a>
        ${FOOTER_LINKS}
        <button class="link" type="button" data-feedback-open>Send feedback</button>
        <a class="link" href="/terms.html">Terms &amp; refunds</a>
      </nav>
      <a class="btn btn-small kofi-btn" href="https://ko-fi.com/kipergil" target="_blank" rel="noopener">☕ Buy me a coffee</a>
    </div>
  </footer>
  <script type="module">import { initThemeToggle } from "/js/theme.js"; initThemeToggle(document.getElementById("themeToggle"));</script>`;

// Horizontal bar chart: old way vs SnapScoreCard, total minutes per unit.
function chart(p) {
  const old = p.compare.rows.reduce((t, r) => t + r[1], 0);
  const snap = p.compare.rows.reduce((t, r) => t + r[2], 0);
  const pct = (m) => Math.max(2, Math.round((m / old) * 100));
  const scale = p.compare.scale
    ? `<p class="uc-scale"><b>${esc(p.compare.scale.label)}:</b> about <b>${fmtMin(round5(old * p.compare.scale.fixtures))}</b> the old way vs <b>${fmtMin(round5(snap * p.compare.scale.fixtures))}</b> with SnapScoreCard: roughly <b>${fmtMin(round5((old - snap) * p.compare.scale.fixtures))}</b> back.</p>`
    : "";
  return `<section class="card uc-chart" aria-labelledby="t-${p.slug}">
      <h2 id="t-${p.slug}">Time ${esc(p.compare.unit)}</h2>
      <div class="uc-bars" role="img" aria-label="Old way ${fmtMin(old)}, SnapScoreCard ${fmtMin(snap)}">
        <div class="uc-bar-row"><span class="uc-bar-lbl">Old way</span><span class="uc-bar old" style="--w:${pct(old)}%"></span><b>${fmtMin(old)}</b></div>
        <div class="uc-bar-row"><span class="uc-bar-lbl">SnapScoreCard</span><span class="uc-bar new" style="--w:${pct(snap)}%"></span><b>${fmtMin(snap)}</b></div>
      </div>
      <div class="table-scroll"><table class="uc-steps">
        <thead><tr><th>Step</th><th class="num">Old way</th><th class="num"><span class="uc-long">SnapScoreCard</span><span class="uc-short">Snap</span></th><th>How</th></tr></thead>
        <tbody>${p.compare.rows.map((r) => `<tr><td>${esc(r[0])}</td><td class="num">${fmtMin(r[1])}</td><td class="num hi">${fmtMin(r[2])}</td><td class="muted">${esc(r[3])}</td></tr>`).join("")}</tbody>
        <tfoot><tr><th>Total</th><th class="num">${fmtMin(old)}</th><th class="num hi">${fmtMin(snap)}</th><th></th></tr></tfoot>
      </table></div>
      ${scale}
      <p class="uc-note">Times are typical estimates for doing each step by hand; yours will vary with card size and how you share results.</p>
    </section>`;
}

// "Pick a pack" module. `rec` is the pack this page recommends (highlighted).
function packsSection(rec) {
  return `<section class="card uc-packs" aria-labelledby="packs-h">
      <h2 id="packs-h">Pick a scan pack</h2>
      <p class="muted">Start free: 3 scans on any device, plus 1 more when you create a free account. Then buy scans as you need them. One scan reads one scorecard, and everything else is free: checking, images, public links and PDFs.</p>
      <div class="packs">${PACKS.map((k) => {
        const best = k.code === rec;
        const badge = best ? "Recommended" : k.badge;
        return `
        <div class="pack${best ? " best" : ""}" data-pack="${k.code}">
          ${badge ? `<span class="pack-badge">${esc(badge)}</span>` : ""}
          <b class="pack-name">${esc(k.name)}</b>
          <span class="pack-scans">${k.scans} scans</span>
          <span class="pack-price">${gbp(k.price)}</span>
          <span class="pack-per">${perScan(k.price, k.scans)}</span>
          <span class="pack-fit">${esc(k.fit)}</span>
          <a class="btn btn-small${best ? "" : " btn-ghost"}" href="/?buy=${k.code}">Buy ${esc(k.name)}</a>
        </div>`;
      }).join("")}
      </div>
      <p class="buy-note">Secure payment by Stripe. Scans never expire, and a read that fails isn't charged. All sales are final, except where the law says otherwise. <a href="/terms.html">Terms</a></p>
    </section>
    <script>
      // Keep prices in step with what's on sale (falls back to the built-in prices).
      fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((d) => {
        (d && d.packages || []).forEach((k) => {
          const el = document.querySelector('.uc-packs [data-pack="' + k.code + '"]');
          if (!el) return;
          const cur = (k.currency || "gbp").toUpperCase();
          const fmt = (m) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur }).format(m / 100);
          el.querySelector(".pack-scans").textContent = k.scans + " scans";
          el.querySelector(".pack-price").textContent = fmt(k.price_minor);
          const per = k.price_minor / k.scans;
          el.querySelector(".pack-per").textContent = (cur === "GBP" && per < 100 ? Math.round(per) + "p" : fmt(Math.round(per))) + " per scan";
        });
      }).catch(() => {});
    </script>`;
}

function personaPage(p) {
  const url = `${ORIGIN}/for/${p.slug}.html`;
  return `${head({ title: p.metaTitle, description: p.description, url, ld: { "@context": "https://schema.org", "@type": "WebPage", name: p.metaTitle, description: p.description, url, inLanguage: "en", isPartOf: { "@id": `${ORIGIN}/#website` } } })}
<body class="uc-page">
  ${topbar(p.slug)}
  <main class="uc-main">
    ${crumbs([HOME, FOR, [`For ${p.nav.toLowerCase()}`, url]])}
    <section class="uc-hero">
      <p class="eyebrow">${esc(p.eyebrow)}</p>
      <h1>${esc(p.h1)}</h1>
      <p class="lede">${esc(p.lede)}</p>
      <div class="uc-cta"><a class="btn" href="/">Read a scorecard free</a><a class="btn btn-ghost" href="/#/help">See how it works</a></div>
      <p class="uc-stat"><b>${esc(p.stat.value)}</b> <span>${esc(p.stat.label)}</span></p>
    </section>

    <section aria-labelledby="pain">
      <h2 id="pain" class="uc-h2">The old way</h2>
      <div class="uc-grid">${p.pains.map(([h, t]) => `<div class="card uc-item pain"><h3>${esc(h)}</h3><p>${esc(t)}</p></div>`).join("")}</div>
    </section>

    <section aria-labelledby="gain">
      <h2 id="gain" class="uc-h2">With SnapScoreCard</h2>
      <div class="uc-grid">${p.gains.map(([h, t]) => `<div class="card uc-item gain"><h3>${esc(h)}</h3><p>${esc(t)}</p></div>`).join("")}</div>
    </section>

    ${chart(p)}

    <section class="card" aria-labelledby="cmp">
      <h2 id="cmp">Side by side</h2>
      <div class="table-scroll"><table class="uc-compare">
        <thead><tr><th></th><th>Old way</th><th>SnapScoreCard</th></tr></thead>
        <tbody>${p.table.map(([a, b, c]) => `<tr><th scope="row">${esc(a)}</th><td>${esc(b)}</td><td class="hi">${esc(c)}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>

    <section class="uc-two">
      <div class="card"><h2>What it costs</h2><p>${esc(p.pricing)}</p></div>
      <div class="card"><h2>Tips</h2><ul>${p.tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>
    </section>

    <section class="uc-final card">
      <h2>Try it on your next card</h2>
      <p class="muted">No account needed for your first scans. Table tennis, padel and pickleball.</p>
      <a class="btn" href="/">Read a scorecard free</a>
    </section>

    ${packsSection(p.pack)}
    <p class="uc-more">Also for: ${PERSONAS.filter((x) => x !== p).map((x) => `<a href="/for/${x.slug}.html">${esc(x.title.replace("SnapScoreCard for ", ""))}</a>`).join(" · ")}</p>
  </main>
  ${footer}
</body>
</html>
`;
}

function toolsPage() {
  const url = `${ORIGIN}/tools.html`;
  const host = (u) => new URL(u).host.replace(/^www\./, "");
  const card = (t) => `
      <article class="card tool-card${t.featured ? " tool-featured" : ""}">
        <a class="tool-shot" href="${t.url}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">
          <img src="/img/tools/${t.img}.jpg" alt="" width="640" height="430" loading="lazy">
        </a>
        <div class="tool-body">
          <span class="tool-badges"><span class="tool-badge${t.featured ? " is-accent" : ""}">${esc(t.badge)}</span>${t.tag ? `<span class="tool-badge is-plain">${esc(t.tag)}</span>` : ""}</span>
          <h2>${esc(t.name)}</h2>
          <p>${esc(t.desc)}</p>
        </div>
        <div class="tool-foot">
          <span class="tool-host">${esc(t.host || host(t.url))}</span>
          <a class="btn btn-small" href="${t.url}" target="_blank" rel="noopener">${esc(t.open || "Open")}<span class="sr-only"> ${esc(t.name)}</span></a>
        </div>
      </article>`;
  return `${head({ title: "More table tennis tools from the maker of SnapScoreCard", description: "Free table tennis apps from the maker of SnapScoreCard: umpire scoreboard and study app, gear benchmark, tournament desk, camp finder and places to play.", url, ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "More table tennis tools", url, inLanguage: "en", isPartOf: { "@id": `${ORIGIN}/#website` },
    mainEntity: { "@type": "ItemList", itemListElement: TOOLS.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, url: t.url })) } } })}
<body class="uc-page">
  ${topbar("")}
  <main class="uc-main uc-tools">
    ${crumbs([HOME, ["More table tennis tools", url]])}
    <section class="uc-hero">
      <a class="btn btn-ghost btn-small" href="/">← Back to SnapScoreCard</a>
      <h1>More table tennis tools</h1>
      <p class="lede">SnapScoreCard is one of a family of table tennis apps built for a league, club mates and anyone who plays. Most are free and none have ads. Pick the one you need.</p>
    </section>
    <section class="tool-grid" aria-label="Table tennis tools">${TOOLS.map(card).join("")}
    </section>
    <section class="tools-more card">
      <h2>Not only table tennis</h2>
      <p class="muted">See every tool from the same maker, from London trip planning to community directories, in one place.</p>
      <a class="btn btn-ghost" href="${ALL_TOOLS}" target="_blank" rel="noopener">All my tools ↗</a>
    </section>
  </main>
  ${footer}
</body>
</html>
`;
}

function hubPage() {
  const url = `${ORIGIN}/for/`;
  return `${head({ title: "Who SnapScoreCard is for: clubs, tournaments and captains", description: "How clubs, tournament organisers and team captains use SnapScoreCard to turn paper scorecards into results, images and links in minutes.", url, ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "Who SnapScoreCard is for", url, inLanguage: "en", isPartOf: { "@id": `${ORIGIN}/#website` },
    mainEntity: { "@type": "ItemList", itemListElement: PERSONAS.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: `For ${p.nav.toLowerCase()}`, url: `${ORIGIN}/for/${p.slug}.html` })) } } })}
<body class="uc-page">
  ${topbar("")}
  <main class="uc-main">
    ${crumbs([HOME, FOR])}
    <section class="uc-hero">
      <p class="eyebrow">Who it's for</p>
      <h1>Paper scorecards to published results, in minutes</h1>
      <p class="lede">Whoever ends up typing the results, SnapScoreCard does it for them: snap the card, check the scores, then post an image, share a link or download a PDF.</p>
    </section>
    <div class="uc-grid uc-hub">
      ${PERSONAS.map((p) => `<a class="card uc-persona" href="/for/${p.slug}.html">
        <p class="eyebrow">${esc(p.eyebrow)}</p>
        <h2>${esc(p.h1)}</h2>
        <p class="uc-stat"><b>${esc(p.stat.value)}</b> <span>${esc(p.stat.label)}</span></p>
        <span class="link">Read more →</span>
      </a>`).join("")}
    </div>

    ${packsSection(null)}
  </main>
  ${footer}
</body>
</html>
`;
}

fs.mkdirSync(path.join(ROOT, "for"), { recursive: true });
// ---------- Free printable score sheets: /score-sheets/ and /score-sheets/<sport>.html ----------
const SHEETS_URL = `${ORIGIN}/score-sheets/`;
const SHEETS = ["Score sheets", SHEETS_URL];
const sheetCount = (sp) => sp.sheets.length;
const fit = (t, max) => (t.length <= max ? t : t.slice(0, t.lastIndexOf(" ", max - 1)).replace(/[,;:]$/, "") + "…");
const sheetCard = (sp, sh) => `
      <article class="card sheet-card">
        <a class="sheet-shot" href="${pdfPath(sh, PAPERS[0])}" tabindex="-1" aria-hidden="true"><img src="${previewPath(sh)}" alt="" width="794" height="680" loading="lazy"></a>
        <div class="sheet-body">
          <h3>${esc(sh.name)}</h3>
          <p>${esc(sh.use)}</p>
        </div>
        <div class="sheet-dl">${PAPERS.map((pp, i) => `<a class="btn btn-small${i ? " btn-ghost" : ""}" href="${pdfPath(sh, pp)}" download>Download ${esc(pp.label)} PDF<span class="sr-only"> of the ${esc(sp.name.toLowerCase())} ${esc(sh.name.toLowerCase())}</span></a>`).join("")}</div>
      </article>`;
const docLd = (sp, sh) => ({ "@type": "DigitalDocument", name: `${sp.name} ${sh.name.toLowerCase()}`, description: sh.use, encodingFormat: "application/pdf",
  url: `${ORIGIN}${pdfPath(sh, PAPERS[0])}`, image: `${ORIGIN}${previewPath(sh)}`, isAccessibleForFree: true, inLanguage: "en",
  associatedMedia: PAPERS.map((pp) => ({ "@type": "MediaObject", name: `${pp.label} PDF`, contentUrl: `${ORIGIN}${pdfPath(sh, pp)}`, encodingFormat: "application/pdf" })) });
const faqBlock = (faq) => `<section class="uc-faq" aria-labelledby="faq-h"><h2 class="uc-h2" id="faq-h">Questions</h2>${faq.map(([q, a]) => `
      <details class="card"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}
    </section>`;
const faqLd = (faq) => ({ "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
const howTo = `<section aria-labelledby="how-h"><h2 class="uc-h2" id="how-h">From paper to results in three steps</h2>
      <ol class="sheet-steps">
        <li><b>Print</b> the sheet in A4 or US Letter and fill it in during the match.</li>
        <li><b>Snap</b> the finished sheet with <a href="/">SnapScoreCard</a>. It reads the names and scores for you.</li>
        <li><b>Share</b>: check the scores, then download a PDF, send a results link or post an Instagram image.</li>
      </ol>
    </section>`;

function sportSheetsPage(sp) {
  const url = `${ORIGIN}/score-sheets/${sp.slug}.html`;
  const n = sheetCount(sp);
  const title = `${sp.name.replace(/\b\w/g, (c) => c.toUpperCase())} Score Sheet: Free Printable PDF (${n} Sheets)`;
  const description = fit(`Free printable ${sp.name.toLowerCase()} score sheets: ${sp.sheets.map((x) => x.name.replace(/ \(.*\)/, "").replace(/^(?!Americano)\w/, (c) => c.toLowerCase())).join(", ")}. A4 and US Letter PDFs.`, 155);
  const others = SHEET_SPORTS.filter((o) => o !== sp);
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${url}#page`, name: sp.h1, description, url, inLanguage: "en", isPartOf: { "@id": `${ORIGIN}/#website` },
      mainEntity: { "@type": "ItemList", numberOfItems: n, itemListElement: sp.sheets.map((sh, i) => ({ "@type": "ListItem", position: i + 1, item: docLd(sp, sh) })) } },
    faqLd(sp.faq),
  ] };
  return `${head({ title, description, url, ld })}
<body class="uc-page">
  ${topbar("")}
  <main class="uc-main">
    ${crumbs([HOME, SHEETS, [sp.name, url]])}
    <section class="uc-hero">
      <p class="eyebrow">Free printable score sheets</p>
      <h1>${esc(sp.h1)}</h1>
      <p class="lede">${esc(sp.lede)}</p>
    </section>
    <section class="sheet-grid" aria-label="${esc(sp.name)} score sheets">${sp.sheets.map((sh) => sheetCard(sp, sh)).join("")}
    </section>
    ${howTo}
    <section class="card sheet-rules" aria-labelledby="rules-h">
      <h2 class="uc-h2" id="rules-h">${esc(sp.name)} scoring in brief</h2>
      <p>${esc(sp.scoring.text)}</p>
      <p class="muted">Sources: ${sp.scoring.sources.map(([l, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(l)}</a>`).join(" · ")}</p>
    </section>
    ${faqBlock(sp.faq)}
    <section class="uc-more"><h2 class="uc-h2">Score sheets for other sports</h2>
      <p>${others.map((o) => `<a class="btn btn-ghost btn-small" href="/score-sheets/${o.slug}.html">${esc(o.name)} score sheets</a>`).join(" ")} <a class="btn btn-ghost btn-small" href="/score-sheets/">All score sheets</a></p>
    </section>
    <section class="uc-final card">
      <h2>Filled in a sheet?</h2>
      <p class="muted">Snap it and get the results, a PDF, an Instagram image and a shareable link in about a minute.</p>
      <a class="btn" href="/">Read a scorecard free</a>
    </section>
  </main>
  ${footer}
</body>
</html>
`;
}

// Copy-paste snippets for club and league sites (the site's linkable asset is the sheet pack).
const SNIPPETS = [
  ["Link to the free score sheets", `<a href="${ORIGIN}/score-sheets/">Free printable table tennis, pickleball and padel score sheets</a>`],
  ["Results badge for your results page", `<a href="${ORIGIN}/" title="Scorecards read with SnapScoreCard"><img src="${ORIGIN}/badge/snapscorecard.svg" width="236" height="40" alt="Results by SnapScoreCard"></a>`],
];
const linkToUs = `<section class="card link-to-us" aria-labelledby="h-link">
      <h2 class="uc-h2" id="h-link">Share the sheets on your club or league site</h2>
      <p class="muted">Print and copy the sheets as often as you like. If they help your players, a link from your site helps others find them too.</p>
      ${SNIPPETS.map(([label, code], i) => `<div class="embed-item">
        <p class="embed-label"><b>${esc(label)}</b>${i === 1 ? ` <img src="/badge/snapscorecard.svg" width="236" height="40" alt="" loading="lazy">` : ""}</p>
        <pre class="embed-code"><code id="snip-${i}">${esc(code)}</code></pre>
        <button class="btn btn-small btn-ghost" type="button" data-copy="snip-${i}">Copy code</button>
      </div>`).join("")}
      <script>document.querySelectorAll("[data-copy]").forEach(function(b){b.addEventListener("click",function(){var t=document.getElementById(b.dataset.copy).textContent;navigator.clipboard&&navigator.clipboard.writeText(t).then(function(){b.textContent="Copied";setTimeout(function(){b.textContent="Copy code"},1600)})})});</script>
    </section>`;

function sheetsHubPage() {
  const url = SHEETS_URL;
  const total = SHEET_SPORTS.reduce((t, sp) => t + sheetCount(sp), 0);
  const title = "Free Printable Score Sheets: Table Tennis, Padel, Pickleball";
  const description = fit(`${total} free printable score sheets for table tennis, pickleball and padel: match sheets, team league cards, a round robin and an Americano sheet. A4 and Letter.`, 155);
  const ld = { "@context": "https://schema.org", "@type": "CollectionPage", name: "Free printable score sheets", description, url, inLanguage: "en", isPartOf: { "@id": `${ORIGIN}/#website` },
    mainEntity: { "@type": "ItemList", numberOfItems: SHEET_SPORTS.length, itemListElement: SHEET_SPORTS.map((sp, i) => ({ "@type": "ListItem", position: i + 1, name: `${sp.name} score sheets`, url: `${ORIGIN}/score-sheets/${sp.slug}.html` })) } };
  return `${head({ title, description, url, ld })}
<body class="uc-page">
  ${topbar("")}
  <main class="uc-main">
    ${crumbs([HOME, SHEETS])}
    <section class="uc-hero">
      <p class="eyebrow">Free to print and share</p>
      <h1>Free printable score sheets</h1>
      <p class="lede">${total} score sheets for table tennis, pickleball and padel, each as an A4 and a US Letter PDF. They are laid out in clear boxes, so when the match is over you can snap the sheet with SnapScoreCard and get the results online.</p>
    </section>
    ${SHEET_SPORTS.map((sp) => `<section aria-labelledby="h-${sp.slug}">
      <h2 class="uc-h2" id="h-${sp.slug}"><a href="/score-sheets/${sp.slug}.html">${esc(sp.name)} score sheets</a></h2>
      <div class="sheet-grid">${sp.sheets.map((sh) => sheetCard(sp, sh)).join("")}
      </div>
    </section>`).join("\n    ")}
    ${howTo}
    ${linkToUs}
    <section class="uc-final card">
      <h2>Filled in a sheet?</h2>
      <p class="muted">Snap it and get the results, a PDF, an Instagram image and a shareable link in about a minute.</p>
      <a class="btn" href="/">Read a scorecard free</a>
    </section>
  </main>
  ${footer}
</body>
</html>
`;
}

// ---------- Page shell for server-rendered pages (lib/guides.js): the same head, topbar and footer ----------
// Placeholders are filled (already escaped) at request time: %%TITLE%% %%DESC%% %%URL%% %%ROBOTS%% %%LD%% %%MAIN%%.
fs.writeFileSync(path.join(ROOT, "..", "lib", "page-template.html"),
  `${head({ title: "%%TITLE%%", description: "%%DESC%%", url: "%%URL%%" }).replace("</head>", "  %%ROBOTS%%%%LD%%\n</head>")}
<body class="uc-page">
  ${topbar("")}
  <main class="uc-main uc-guide">
%%MAIN%%
  </main>
  ${footer}
</body>
</html>
`);

// ---------- Home page and terms: head tags and JSON-LD, written between <!-- seo:start --> and <!-- seo:end --> ----------
const stripTags = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
function pageHead({ title, description, url, ld }) {
  return `  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="SnapScoreCard" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${url}" />
${SHARE_TAGS(title, description)}
${ICON_TAGS}${ld ? `\n  ${jsonLd(ld)}` : ""}`;
}
function writeSeoBlock(file, block) {
  const f = path.join(ROOT, file);
  const html = fs.readFileSync(f, "utf8");
  const re = /(<!-- seo:start[^>]*-->)[\s\S]*?(\s*<!-- seo:end -->)/;
  if (!re.test(html)) throw new Error(`${file}: seo markers missing`);
  fs.writeFileSync(f, html.replace(re, (_, a, b) => `${a}\n${block}${b}`));
}
{
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const faq = [...(html.match(/<section class="card" id="g-faq">[\s\S]*?<\/section>/)?.[0] || "").matchAll(/<details><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)]
    .map(([, q, a]) => ({ "@type": "Question", name: stripTags(q), acceptedAnswer: { "@type": "Answer", text: stripTags(a) } }));
  const title = "AI Scorecard Reader for Table Tennis, Padel & Pickleball";
  const description = "Photograph a table tennis, padel or pickleball score sheet and get a clean PDF, a shareable results link and an Instagram result card. Free to try.";
  const graph = [
    { "@type": "WebSite", "@id": `${ORIGIN}/#website`, name: "SnapScoreCard", alternateName: ["Snap Score Card", "snapscorecard.xyz"], url: `${ORIGIN}/`, inLanguage: "en", publisher: { "@id": `${ORIGIN}/#org` } },
    { "@type": "Organization", "@id": `${ORIGIN}/#org`, name: "SnapScoreCard", url: `${ORIGIN}/`, logo: { "@type": "ImageObject", url: `${ORIGIN}/icon-512.png`, width: 512, height: 512 } },
    { "@type": "WebApplication", "@id": `${ORIGIN}/#app`, name: "SnapScoreCard", url: `${ORIGIN}/`, description, applicationCategory: "SportsApplication", operatingSystem: "Any (web browser)",
      browserRequirements: "Requires a modern web browser", image: `${ORIGIN}/og-image.jpg`, inLanguage: "en", publisher: { "@id": `${ORIGIN}/#org` },
      featureList: ["Reads table tennis, padel and pickleball scorecards from a photo or PDF", "Editable check step with automatic totals", "PDF download", "Shareable public results link", "Instagram-ready result image"],
      offers: { "@type": "Offer", price: "0", priceCurrency: "GBP", description: "Free scans to try; scan packs available" } },
  ];
  if (faq.length) graph.push({ "@type": "FAQPage", "@id": `${ORIGIN}/#faq`, mainEntity: faq });
  writeSeoBlock("index.html", pageHead({ title, description, url: `${ORIGIN}/`, ld: { "@context": "https://schema.org", "@graph": graph } }));
  writeSeoBlock("terms.html", pageHead({ title: "Terms, Refunds & Privacy · SnapScoreCard", description: "SnapScoreCard terms of use, how scan pack purchases and refunds work, and how your personal data is handled.", url: `${ORIGIN}/terms.html`,
    ld: { "@context": "https://schema.org", "@type": "WebPage", name: "Terms, Refunds & Privacy", url: `${ORIGIN}/terms.html`, inLanguage: "en", isPartOf: { "@id": `${ORIGIN}/#website` } } }));
  console.log("home FAQ questions in JSON-LD:", faq.length);
}

for (const p of PERSONAS) fs.writeFileSync(path.join(ROOT, "for", `${p.slug}.html`), personaPage(p));
fs.writeFileSync(path.join(ROOT, "for", "index.html"), hubPage());
fs.writeFileSync(path.join(ROOT, "tools.html"), toolsPage());
fs.writeFileSync(path.join(ROOT, "score-sheets", "index.html"), sheetsHubPage());
for (const sp of SHEET_SPORTS) fs.writeFileSync(path.join(ROOT, "score-sheets", `${sp.slug}.html`), sportSheetsPage(sp));

const urls = ["/", "/for/", ...PERSONAS.map((p) => `/for/${p.slug}.html`), "/score-sheets/", ...SHEET_SPORTS.map((sp) => `/score-sheets/${sp.slug}.html`), "/tools.html", "/terms.html"];
// lastmod = date of the last commit that changed the page's file, or today if it has uncommitted changes.
function lastmod(u) {
  const file = path.join(ROOT, u.endsWith("/") ? `${u}index.html` : u);
  const git = (args) => { try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim(); } catch { return ""; } };
  const dirty = git(["status", "--porcelain", "--", file]);
  return (!dirty && git(["log", "-1", "--format=%cs", "--", file])) || new Date().toISOString().slice(0, 10);
}
fs.writeFileSync(
  path.join(ROOT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${ORIGIN}${u}</loc><lastmod>${lastmod(u)}</lastmod></url>`).join("\n")}\n</urlset>\n`
);
// llms.txt: a plain map of the site for AI assistants (https://llmstxt.org/).
fs.writeFileSync(path.join(ROOT, "llms.txt"), `# SnapScoreCard

> SnapScoreCard is a web app that reads a photo or PDF of a paper table tennis, padel or pickleball scorecard with AI and turns it into a checked digital result: a PDF, a shareable results link and an Instagram result image. The first scans are free; more scans are sold in packs.

## Main pages

- [Read a scorecard](${ORIGIN}/): upload a photo or PDF of a score sheet
- [How to use](${ORIGIN}/#/help): step-by-step guide to the app

## Who it's for

${PERSONAS.map((p) => `- [${p.title}](${ORIGIN}/for/${p.slug}.html): ${p.description}`).join("\n")}

## Free resources

- [Free printable score sheets](${ORIGIN}/score-sheets/): A4 and US Letter PDFs
${SHEET_SPORTS.map((sp) => `- [${sp.name} score sheets](${ORIGIN}/score-sheets/${sp.slug}.html)`).join("\n")}
- [Scoring guides](${ORIGIN}/guides/)

## Optional

- [More table tennis tools](${ORIGIN}/tools.html)
- [Terms and refunds](${ORIGIN}/terms.html)
`);

// Published guides live in Directus and have their own sitemap, served by lib/guides.js.
fs.writeFileSync(path.join(ROOT, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /s/\n\nSitemap: ${ORIGIN}/sitemap.xml\nSitemap: ${ORIGIN}/guides/sitemap.xml\n`);
console.log("wrote", PERSONAS.length + 2, "pages, sitemap.xml, robots.txt");
