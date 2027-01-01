// Renders the free printable score sheets (scripts/score-sheets-data.mjs) to PDF (A4 + US Letter) and a JPEG preview.
// Run after changing a sheet: node scripts/score-sheets-render.mjs   (needs Playwright's Chromium; the output is committed)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath, pathToFileURL } from "url";
import { SPORTS, PAPERS, pdfPath, previewPath } from "./score-sheets-data.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const FONT = pathToFileURL(path.join(PUBLIC, "fonts", "bricolage-latin.woff2")).href;
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const css = (paper) => `
@font-face { font-family: B; src: url(${FONT}) format("woff2"); font-weight: 200 800; }
@page { size: ${paper.css}; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 10.5pt/1.3 B, Arial, sans-serif; color: #111; }
.top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2.5pt solid #111; padding-bottom: 5pt; margin-bottom: 9pt; }
.top h1 { font-size: 19pt; margin: 0; font-weight: 800; letter-spacing: -.01em; }
.top .sport { font-size: 9pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #c2410c; }
.top .brand { font-size: 8.5pt; color: #555; text-align: right; }
.fields { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6pt 10pt; margin-bottom: 10pt; }
.f { border-bottom: 1pt solid #111; padding-top: 12pt; position: relative; min-height: 24pt; }
.f span { position: absolute; top: 0; left: 0; font-size: 7.5pt; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #444; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
th, td { border: 1pt solid #111; padding: 0 4pt; height: 27pt; vertical-align: middle; }
th { background: #eef1f5; font-size: 8pt; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; height: 20pt; text-align: center; }
td.n, th.n { width: 24pt; text-align: center; font-weight: 700; }
td.g { text-align: center; color: #9aa3ad; font-size: 12pt; }
td.lab { font-weight: 700; font-size: 9.5pt; }
.tot td { font-weight: 800; background: #f6f7f9; }
.note { font-size: 8.5pt; color: #444; margin: 7pt 0 0; }
.sign { display: grid; grid-template-columns: 1fr 1fr; gap: 24pt; margin-top: 18pt; }
.foot { position: fixed; bottom: 0; left: 0; right: 0; font-size: 8pt; color: #555; border-top: .75pt solid #bbb; padding-top: 4pt; display: flex; justify-content: space-between; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 12pt; margin-bottom: 8pt; }
.players td { height: 24pt; }
.grid td { height: 44pt; }
.grid td.x { background: #d9dde3; }
h2 { font-size: 10pt; text-transform: uppercase; letter-spacing: .08em; margin: 12pt 0 5pt; }
`;

const fields = (h) => `<div class="fields">${h.map(([l, span]) => `<div class="f" style="grid-column: span ${span}"><span>${esc(l)}</span></div>`).join("")}</div>`;
const gameCols = (s) => Array.from({ length: s.games }, (_, i) => `<th>${esc(s.gameLabel.trim())}${s.gameLabel.endsWith(" ") ? " " : ""}${i + 1}</th>`).join("");
const gameCells = (s) => `<td class="g">–</td>`.repeat(s.games);

function body(sport, s) {
  if (s.kind === "matches") {
    return `${fields(s.header)}
<table><colgroup><col style="width:24pt"><col><col>${`<col style="width:${s.games > 5 ? 42 : 56}pt">`.repeat(s.games)}<col style="width:44pt"><col style="width:64pt"></colgroup>
<tr><th class="n">#</th><th>${esc(s.sides[0])}</th><th>${esc(s.sides[1])}</th>${gameCols(s)}<th>${s.gameLabel.startsWith("Set") ? "Sets" : "Games"}</th><th>Winner</th></tr>
${Array.from({ length: s.rows }, (_, i) => `<tr><td class="n">${i + 1}</td><td></td><td></td>${gameCells(s)}<td class="g">–</td><td></td></tr>`).join("\n")}
</table>`;
  }
  if (s.kind === "team") {
    const players = s.players
      ? `<div class="two">${s.players.map((ps, k) => `<table class="players"><colgroup><col style="width:24pt"><col></colgroup><tr><th colspan="2">${esc(s.teamLabels[k])} players</th></tr>${ps.map((p) => `<tr><td class="n">${p}</td><td></td></tr>`).join("")}</table>`).join("")}</div>`
      : "";
    return `${fields(s.header)}
<div class="two"><div class="f"><span>${esc(s.teamLabels[0])}</span></div><div class="f"><span>${esc(s.teamLabels[1])}</span></div></div>
${players}
<table><colgroup><col style="width:${s.players ? 52 : 60}pt"><col><col>${`<col style="width:52pt">`.repeat(s.games)}<col style="width:40pt"><col style="width:40pt"></colgroup>
<tr><th>Match</th><th>${esc(s.teamLabels[0])}</th><th>${esc(s.teamLabels[1])}</th>${gameCols(s)}<th>Home</th><th>Away</th></tr>
${s.order.map((o) => `<tr><td class="lab">${esc(o)}</td><td></td><td></td>${gameCells(s)}<td></td><td></td></tr>`).join("\n")}
<tr class="tot"><td colspan="${3 + s.games}" style="text-align:right">Match result (${s.gameLabel.startsWith("Set") ? "rubbers" : "matches"} won)</td><td></td><td></td></tr>
</table>
<div class="sign"><div class="f"><span>${esc(s.teamLabels[0])} captain</span></div><div class="f"><span>${esc(s.teamLabels[1])} captain</span></div></div>`;
  }
  if (s.kind === "grid") {
    const n = s.size;
    return `${fields(s.header)}
<table class="grid"><colgroup><col style="width:24pt"><col style="width:110pt">${`<col>`.repeat(n)}<col style="width:42pt"><col style="width:46pt"><col style="width:40pt"></colgroup>
<tr><th class="n">#</th><th>Player / team</th>${Array.from({ length: n }, (_, i) => `<th>v ${i + 1}</th>`).join("")}<th>Wins</th><th>+/−</th><th>Place</th></tr>
${Array.from({ length: n }, (_, r) => `<tr><td class="n">${r + 1}</td><td></td>${Array.from({ length: n }, (_, c) => `<td class="${r === c ? "x" : "g"}">${r === c ? "" : "–"}</td>`).join("")}<td></td><td></td><td></td></tr>`).join("\n")}
</table>`;
  }
  if (s.kind === "americano") {
    return `${fields(s.header)}
<h2>Players</h2>
<table class="players"><colgroup>${`<col style="width:24pt"><col>`.repeat(4)}</colgroup>
${[0, 1].map((r) => `<tr>${[1, 2, 3, 4].map((c) => `<td class="n">${r * 4 + c}</td><td></td>`).join("")}</tr>`).join("")}</table>
<h2>Rounds</h2>
<table><colgroup><col style="width:46pt"><col style="width:46pt"><col><col style="width:50pt"><col><col style="width:50pt"></colgroup>
<tr><th>Round</th><th>Court</th><th>Pair (players)</th><th>Points</th><th>Pair (players)</th><th>Points</th></tr>
${Array.from({ length: s.rounds }, (_, r) => Array.from({ length: s.courts }, (_, c) => `<tr><td class="lab" style="text-align:center">${c === 0 ? r + 1 : ""}</td><td class="n">${c + 1}</td><td class="g">&amp;</td><td></td><td class="g">&amp;</td><td></td></tr>`).join("")).join("\n")}
</table>
<h2>Totals</h2>
<table class="players"><tr>${Array.from({ length: s.players }, (_, i) => `<th>${i + 1}</th>`).join("")}</tr><tr>${"<td></td>".repeat(s.players)}</tr></table>`;
  }
  throw new Error(`unknown kind ${s.kind}`);
}

const page = (sport, s, paper) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(sport.name)} ${esc(s.name)}</title><style>${css(paper)}</style></head><body>
<div class="top"><div><div class="sport">${esc(sport.name)} score sheet</div><h1>${esc(s.name)}</h1></div><div class="brand">Free to print and share<br>snapscorecard.xyz</div></div>
${body(sport, s)}
<p class="note">${esc(s.note)}</p>
<div class="foot"><span>Finished? Snap this sheet at <b>snapscorecard.xyz</b> for the results, a PDF and an Instagram image.</span><span>${esc(paper.label)}</span></div>
</body></html>`;

fs.mkdirSync(path.join(PUBLIC, "score-sheets", "pdf"), { recursive: true });
fs.mkdirSync(path.join(PUBLIC, "score-sheets", "img"), { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ deviceScaleFactor: 1 });
for (const sport of SPORTS) {
  for (const s of sport.sheets) {
    for (const paper of PAPERS) {
      const pg = await ctx.newPage();
      await pg.setContent(page(sport, s, paper), { waitUntil: "load" });
      await pg.evaluate(() => document.fonts.ready);
      await pg.pdf({ path: path.join(PUBLIC, pdfPath(s, paper)), preferCSSPageSize: true, printBackground: true });
      if (paper.id === "a4") {
        // Preview: the A4 sheet at 96 dpi-ish, cropped to the top 60% so the table reads in a thumbnail.
        await pg.setViewportSize({ width: 794, height: 1123 });
        await pg.emulateMedia({ media: "print" });
        await pg.addStyleTag({ content: "body{padding:45px} .foot{position:absolute;bottom:45px;left:45px;right:45px}" });
        await pg.screenshot({ path: path.join(PUBLIC, previewPath(s)), type: "jpeg", quality: 78, clip: { x: 0, y: 0, width: 794, height: 680 } });
      }
      await pg.close();
    }
    console.log("rendered", s.id);
  }
}
await browser.close();
