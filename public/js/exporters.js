// Document exports: plain text, Markdown, CSV, JSON, Word (.doc) and PDF.
import { displayTitle, gameString as rawGameString, metaLine, resultString, sideLabels, sides, slug } from "./model.js";
import { formatUnit, sportOf } from "./sports.js";

// Game/set scores formatted for the card's sport (padel tiebreaks as 7-6(5)).
const scoresOf = (d, m) => rawGameString(m, "-", sportOf(d).id);

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const winnerName = (m) => (m.winner === "home" ? m.home_player : m.winner === "away" ? m.away_player : "");

export function toText(d) {
  const s = sides(d);
  const lines = [displayTitle(d).toUpperCase()];
  const meta = [sportOf(d).label, metaLine(d)].filter(Boolean).join(" · ");
  if (meta) lines.push(meta);
  lines.push("");
  if (s) lines.push(`${s.home}  ${s.homeScore ?? "-"} – ${s.awayScore ?? "-"}  ${s.away}`, "");
  d.matches.forEach((m, i) => {
    const label = m.label || `Match ${i + 1}`;
    lines.push(`${label}: ${m.home_player || "?"} v ${m.away_player || "?"}   ${resultString(m)}`.trimEnd());
    const g = scoresOf(d, m);
    if (g) lines.push(`    ${sportOf(d).units}: ${g}`);
  });
  if (d.notes) lines.push("", `Notes: ${d.notes}`);
  return lines.join("\n");
}

const mdCell = (v) => String(v ?? "").replace(/\|/g, "\\|");

export function toMarkdown(d) {
  const s = sides(d);
  const out = [`# ${mdCell(displayTitle(d))}`];
  const meta = [sportOf(d).label, metaLine(d)].filter(Boolean).join(" · ");
  if (meta) out.push(`_${meta}_`);
  out.push("");
  if (s) out.push(`**${mdCell(s.home)} ${s.homeScore ?? "-"} – ${s.awayScore ?? "-"} ${mdCell(s.away)}**`, "");
  const [a, b] = sideLabels(d);
  out.push(`| # | ${a} | ${b} | ${sportOf(d).units} | Result | Winner |`, "|---|---|---|---|---|---|");
  d.matches.forEach((m, i) => {
    out.push(`| ${mdCell(m.label || i + 1)} | ${mdCell(m.home_player)} | ${mdCell(m.away_player)} | ${scoresOf(d, m)} | ${resultString(m)} | ${mdCell(winnerName(m))} |`);
  });
  if (d.notes) out.push("", `**Notes:** ${mdCell(d.notes)}`);
  return out.join("\n") + "\n";
}

const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(d) {
  const sp = sportOf(d);
  const maxGames = Math.max(0, ...d.matches.map((m) => m.games.length));
  const [a, b] = sideLabels(d);
  const head = ["Match", a, b];
  for (let i = 1; i <= maxGames; i++) {
    head.push(`${sp.abbr}${i} ${a.toLowerCase()}`, `${sp.abbr}${i} ${b.toLowerCase()}`);
    if (sp.id === "padel") head.push(`${sp.abbr}${i} tiebreak`);
  }
  head.push(`${a} ${sp.units.toLowerCase()}`, `${b} ${sp.units.toLowerCase()}`, "Winner");
  const rows = [head];
  d.matches.forEach((m, i) => {
    const r = [m.label || i + 1, m.home_player, m.away_player];
    for (let g = 0; g < maxGames; g++) {
      r.push(m.games[g]?.home ?? "", m.games[g]?.away ?? "");
      if (sp.id === "padel") r.push(m.games[g]?.tiebreak ?? "");
    }
    r.push(m.home_games_won ?? "", m.away_games_won ?? "", winnerName(m));
    rows.push(r);
  });
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function toDocHtml(d) {
  const s = sides(d);
  const rows = d.matches
    .map((m, i) => `<tr><td>${esc(m.label || i + 1)}</td><td${m.winner === "home" ? ' class="w"' : ""}>${esc(m.home_player)}</td><td${m.winner === "away" ? ' class="w"' : ""}>${esc(m.away_player)}</td><td>${esc(scoresOf(d, m))}</td><td class="c">${esc(resultString(m))}</td></tr>`)
    .join("");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(displayTitle(d))}</title>
<style>body{font-family:Calibri,Arial,sans-serif;color:#111}h1{font-size:22pt;margin:0}p.meta{color:#555;margin:4pt 0 12pt}p.score{font-size:16pt;font-weight:bold}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:5pt 7pt;font-size:10.5pt}th{background:#0b1a2e;color:#fff;text-align:left}td.c{text-align:center}td.w{font-weight:bold}</style></head>
<body><h1>${esc(displayTitle(d))}</h1><p class="meta">${esc([sportOf(d).label, metaLine(d)].filter(Boolean).join(" · "))}</p>
${s ? `<p class="score">${esc(s.home)} ${s.homeScore ?? "-"} – ${s.awayScore ?? "-"} ${esc(s.away)}</p>` : ""}
<table><tr><th>#</th><th>${sideLabels(d)[0]}</th><th>${sideLabels(d)[1]}</th><th>${sportOf(d).units}</th><th>Result</th></tr>${rows}</table>
${d.notes ? `<p><b>Notes:</b> ${esc(d.notes)}</p>` : ""}</body></html>`;
}

// jsPDF (~200 KB) is only needed for a PDF download, so it is loaded on first use, not with the page.
const PDF_LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
];
let pdfLibs;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("PDF library failed to load. Check your connection and retry."));
    document.head.append(s);
  });
}
export function loadPdfLibs() {
  if (window.jspdf?.jsPDF?.API?.autoTable) return Promise.resolve();
  pdfLibs ||= PDF_LIBS.reduce((p, src) => p.then(() => loadScript(src)), Promise.resolve()).catch((e) => { pdfLibs = null; throw e; });
  return pdfLibs;
}

export async function toPdf(d, photos) {
  await loadPdfLibs();
  const jsPDF = window.jspdf?.jsPDF;
  if (!jsPDF) throw new Error("PDF library failed to load. Check your connection and retry.");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const s = sides(d);
  const M = 44;

  doc.setFillColor(11, 26, 46);
  doc.rect(0, 0, W, 118, "F");
  doc.setFillColor(255, 122, 26);
  doc.circle(W - M - 8, 40, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.text(doc.splitTextToSize(displayTitle(d), W - M * 2 - 30).slice(0, 2), M, 52);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(180, 196, 220);
  doc.text([sportOf(d).label, metaLine(d)].filter(Boolean).join("  ·  "), M, 96);

  if (s) {
    doc.setTextColor(20, 20, 20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text(s.home, M, 156);
    doc.text(s.away, W - M, 156, { align: "right" });
    doc.setFontSize(30);
    doc.setTextColor(255, 122, 26);
    doc.text(`${s.homeScore ?? "-"}  –  ${s.awayScore ?? "-"}`, W / 2, 160, { align: "center" });
  }

  const maxGames = Math.max(0, ...d.matches.map((m) => m.games.length));
  const head = ["#", ...sideLabels(d)];
  for (let i = 1; i <= maxGames; i++) head.push(`${sportOf(d).abbr}${i}`);
  head.push("Result");
  const body = d.matches.map((m, i) => {
    const r = [m.label || String(i + 1), m.home_player, m.away_player];
    for (let g = 0; g < maxGames; g++) {
      const gm = m.games[g];
      r.push(formatUnit(sportOf(d).id, gm));
    }
    r.push(resultString(m));
    return r;
  });
  doc.autoTable({
    startY: s ? 184 : 142,
    head: [head],
    body,
    margin: { left: M, right: M },
    styles: { font: "helvetica", fontSize: 9.5, cellPadding: 5, lineColor: [220, 226, 235], lineWidth: 0.5 },
    headStyles: { fillColor: [11, 26, 46], textColor: 255 },
    alternateRowStyles: { fillColor: [245, 247, 251] },
    columnStyles: { [head.length - 1]: { halign: "center", fontStyle: "bold" } },
    didParseCell: (cell) => {
      if (cell.section !== "body") return;
      const m = d.matches[cell.row.index];
      if ((cell.column.index === 1 && m.winner === "home") || (cell.column.index === 2 && m.winner === "away")) {
        cell.cell.styles.fontStyle = "bold";
      }
    },
  });
  let y = doc.lastAutoTable.finalY + 22;
  if (d.notes) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);
    doc.text("Notes", M, y);
    doc.setFont("helvetica", "normal");
    doc.text(doc.splitTextToSize(d.notes, W - M * 2), M, y + 14);
  }
  doc.setFontSize(8);
  doc.setTextColor(150, 150, 150);
  doc.text("Generated with SnapScoreCard · snapscorecard.xyz", M, doc.internal.pageSize.getHeight() - 24);

  // The original photo, or every page of a multi-page scorecard, one per PDF page.
  const list = !photos ? [] : Array.isArray(photos) ? photos : [photos];
  for (const [i, src] of list.entries()) {
    const img = await loadImage(src);
    doc.addPage();
    const H = doc.internal.pageSize.getHeight();
    const scale = Math.min((W - M * 2) / img.width, (H - M * 2 - 20) / img.height);
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(list.length > 1 ? `Original scorecard · page ${i + 1} of ${list.length}` : "Original scorecard", M, M);
    doc.addImage(src, "JPEG", M, M + 12, img.width * scale, img.height * scale);
  }
  doc.save(`${slug(d)}.pdf`);
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image"));
    img.src = src;
  });
}

export function exportAs(kind, d) {
  const name = slug(d);
  const map = {
    txt: [toText(d), "text/plain", "txt"],
    md: [toMarkdown(d), "text/markdown", "md"],
    csv: ["﻿" + toCsv(d), "text/csv", "csv"],
    json: [JSON.stringify(d, null, 2), "application/json", "json"],
    doc: ["﻿" + toDocHtml(d), "application/msword", "doc"],
  };
  const [content, type, ext] = map[kind];
  download(new Blob([content], { type: `${type};charset=utf-8` }), `${name}.${ext}`);
}
