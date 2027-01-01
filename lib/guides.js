// Guides: /guides/, /guides/<slug> and /guides/sitemap.xml, rendered from Directus snapscorecard_guides.
// Only published and archived guides are read (the service account can't see drafts), so drafts never leak.
// An archived guide keeps its URL (noindex, out of the sitemap) and points to the live guides.
// The page shell (head, topbar, footer) is lib/page-template.html, written by scripts/usecase-pages.mjs.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { db } from "./directus.js";
import { renderMarkdown, markdownText } from "./markdown.js";
import { SPORTS, PAPERS, pdfPath, previewPath } from "../scripts/score-sheets-data.mjs";

const ORIGIN = "https://www.snapscorecard.xyz";
const COLL = "guides"; // db() adds the snapscorecard_ prefix: Directus collection snapscorecard_guides
const FIELDS = "slug,title,description,sport,language,body,sources,date_created,date_updated,date_published";
// Read on first use, not at import: lib/router.js imports this module in every function.
let template;
const TEMPLATE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "page-template.html");
const shell = () => (template ||= fs.readFileSync(TEMPLATE_FILE, "utf8"));
const MIN_GUIDES_FOR_INDEX = 1; // the /guides/ hub is noindex until at least this many guides are published

const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ld = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const nice = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");
const fit = (t, max) => (t.length <= max ? t : t.slice(0, t.lastIndexOf(" ", max - 1)) + "…");

function page({ title, description, url, robots, lds = [], main }) {
  return shell().replaceAll("%%TITLE%%", esc(title)).replaceAll("%%DESC%%", esc(description)).replaceAll("%%URL%%", esc(url))
    .replace("%%ROBOTS%%", robots ? `<meta name="robots" content="${robots}" />\n  ` : "")
    .replace("%%LD%%", lds.map(ld).join("\n  "))
    .replace("%%MAIN%%", main);
}

const crumbs = (items) => ({
  html: `<nav class="uc-crumbs" aria-label="Breadcrumb"><ol>${items.map(([n, u], i) =>
    i === items.length - 1 ? `<li aria-current="page">${esc(n)}</li>` : `<li><a href="${u.replace(ORIGIN, "") || "/"}">${esc(n)}</a></li>`).join("")}</ol></nav>`,
  ld: { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) },
});
const HOME = ["SnapScoreCard", `${ORIGIN}/`];
const GUIDES = ["Guides", `${ORIGIN}/guides/`];

const listPublished = () => db.list(COLL, { fields: FIELDS, filter: { status: { _eq: "published" } }, sort: "-date_published,-date_updated", limit: 200 });

// The sport's live score sheets, so a guide always points at current downloads.
function relatedSheets(sportSlug) {
  const sp = SPORTS.find((s) => s.slug === sportSlug);
  if (!sp) return "";
  return `<section class="guide-related" aria-labelledby="rel-h"><h2 class="uc-h2" id="rel-h">Free ${esc(sp.name.toLowerCase())} score sheets</h2>
    <div class="sheet-grid">${sp.sheets.map((sh) => `
      <article class="card sheet-card">
        <a class="sheet-shot" href="${pdfPath(sh, PAPERS[0])}" tabindex="-1" aria-hidden="true"><img src="${previewPath(sh)}" alt="" width="794" height="680" loading="lazy"></a>
        <div class="sheet-body"><h3>${esc(sh.name)}</h3><p>${esc(sh.use)}</p></div>
        <div class="sheet-dl">${PAPERS.map((pp, i) => `<a class="btn btn-small${i ? " btn-ghost" : ""}" href="${pdfPath(sh, pp)}" download>${esc(pp.label)} PDF</a>`).join("")}</div>
      </article>`).join("")}
    </div>
    <p><a href="/score-sheets/${sp.slug}.html">All ${esc(sp.name.toLowerCase())} score sheets</a></p>
  </section>`;
}

const cta = `<section class="uc-final card"><h2>Got a filled-in scorecard?</h2>
      <p class="muted">Snap it and get the results, a PDF, an Instagram image and a shareable link in about a minute.</p>
      <a class="btn" href="/">Read a scorecard free</a></section>`;

async function guidePage(slug) {
  const g = await db.first(COLL, { slug: { _eq: slug }, status: { _in: ["published", "archived"] } }, { fields: FIELDS + ",status" });
  if (!g) return null;
  const archived = g.status === "archived";
  const url = `${ORIGIN}/guides/${g.slug}`;
  const description = g.description || fit(markdownText(g.body), 155);
  const published = g.date_published || g.date_created;
  const modified = g.date_updated || published;
  const sources = Array.isArray(g.sources) ? g.sources.filter((s) => s && s.url) : [];
  const c = crumbs([HOME, GUIDES, [g.title, url]]);
  const article = { "@context": "https://schema.org", "@type": "Article", headline: g.title, description, url, mainEntityOfPage: url,
    inLanguage: g.language || "en", datePublished: published, dateModified: modified, image: `${ORIGIN}/og-image.jpg`,
    author: { "@type": "Organization", name: "SnapScoreCard", url: `${ORIGIN}/` }, publisher: { "@id": `${ORIGIN}/#org` },
    ...(sources.length ? { citation: sources.map((s) => s.url) } : {}) };
  const main = `    ${c.html}
    <article class="guide">
      <header class="uc-hero">
        <p class="eyebrow">Guide</p>
        <h1>${esc(g.title)}</h1>
        ${archived ? `<p class="card guide-archived">This guide is archived and may be out of date. See the <a href="/guides/">current guides</a>.</p>` : ""}
        <p class="muted guide-date">Updated <time datetime="${day(modified)}">${nice(modified)}</time></p>
      </header>
      <div class="guide-body">${renderMarkdown(g.body)}</div>
      ${sources.length ? `<section class="guide-sources"><h2 class="uc-h2">Sources</h2><ul>${sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label || s.url)}</a></li>`).join("")}</ul></section>` : ""}
    </article>
    ${relatedSheets(g.sport)}
    ${cta}`;
  return page({ title: g.title, description, url, robots: archived ? "noindex,follow" : "", lds: [article, c.ld], main });
}

async function hubPage() {
  const guides = await listPublished();
  const url = `${ORIGIN}/guides/`;
  const c = crumbs([HOME, GUIDES]);
  const list = guides.length
    ? `<div class="tool-grid">${guides.map((g) => `
      <article class="card guide-card"><h2><a href="/guides/${esc(g.slug)}">${esc(g.title)}</a></h2>
        <p class="muted">${esc(g.description || fit(markdownText(g.body), 160))}</p></article>`).join("")}
    </div>`
    : `<p>Guides are on their way. In the meantime, grab a <a href="/score-sheets/">free printable score sheet</a>.</p>`;
  const main = `    ${c.html}
    <section class="uc-hero">
      <p class="eyebrow">Guides</p>
      <h1>Scoring guides for table tennis, pickleball and padel</h1>
      <p class="lede">How scoring works in each sport, and how to fill in a score sheet so the result is right first time.</p>
    </section>
    ${list}
    ${cta}`;
  const lds = [c.ld];
  if (guides.length) lds.push({ "@context": "https://schema.org", "@type": "CollectionPage", name: "SnapScoreCard guides", url, inLanguage: "en",
    mainEntity: { "@type": "ItemList", itemListElement: guides.map((g, i) => ({ "@type": "ListItem", position: i + 1, name: g.title, url: `${ORIGIN}/guides/${g.slug}` })) } });
  return page({ title: "Scoring Guides: Table Tennis, Pickleball & Padel", description: "How scoring works in table tennis, pickleball and padel, and how to fill in a score sheet, with free printable sheets.",
    url, robots: guides.length >= MIN_GUIDES_FOR_INDEX ? "" : "noindex,follow", lds, main });
}

async function sitemap() {
  const guides = await listPublished();
  const rows = [];
  if (guides.length >= MIN_GUIDES_FOR_INDEX) rows.push(`  <url><loc>${ORIGIN}/guides/</loc><lastmod>${day(guides[0].date_updated || guides[0].date_published)}</lastmod></url>`);
  for (const g of guides) rows.push(`  <url><loc>${ORIGIN}/guides/${esc(g.slug)}</loc><lastmod>${day(g.date_updated || g.date_published || g.date_created)}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

const CACHE = "public, max-age=0, s-maxage=600, stale-while-revalidate=86400";

// Returns a router response, or null if the path isn't a guides path.
export async function handleGuides(pathname) {
  let m;
  if (pathname === "/guides" || pathname === "/guides/") {
    return { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": CACHE }, body: await hubPage() };
  }
  if (pathname === "/guides/sitemap.xml") {
    return { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "cache-control": CACHE }, body: await sitemap() };
  }
  if ((m = /^\/guides\/([a-z0-9-]+)\/?$/.exec(pathname))) {
    const html = await guidePage(m[1]);
    if (html) return { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": CACHE }, body: html };
    return { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, s-maxage=60" },
      body: page({ title: "Guide not found · SnapScoreCard", description: "This guide isn't available.", url: `${ORIGIN}/guides/`, robots: "noindex",
        main: `    <section class="uc-hero"><h1>Guide not found</h1><p class="lede">It may have moved. See <a href="/guides/">all guides</a>.</p></section>` }) };
  }
  return null;
}
