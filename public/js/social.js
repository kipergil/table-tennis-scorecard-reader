// Renders an Instagram-ready result card onto a <canvas>.
import { displayTitle, gameString, isSingleMatch, metaLine, resultString, sides } from "./model.js";
import { formatUnit, sportOf } from "./sports.js";
import { drawSportIcon } from "./icons.js";
import qrcode from "./vendor/qrcode.js";

const SITE_HOST = "snapscorecard.xyz";

export const SIZES = {
  post: { w: 1080, h: 1350 },
  square: { w: 1080, h: 1080 },
  story: { w: 1080, h: 1920 },
};

export const THEMES = {
  midnight: { name: "Midnight", bg: ["#0b1a2e", "#14325a"], text: "#f3f6fb", muted: "#9db0cc", accent: "#ff7a1a", panel: "rgba(255,255,255,0.06)", line: "rgba(255,255,255,0.14)", onAccent: "#1a0d02" },
  court: { name: "Court", bg: ["#1556a8", "#0d3a78"], text: "#ffffff", muted: "#bcd3f2", accent: "#ffd23f", panel: "rgba(255,255,255,0.09)", line: "rgba(255,255,255,0.55)", onAccent: "#1b1500" },
  ball: { name: "Ball", bg: ["#ff8a2b", "#ff5d0a"], text: "#1d0c00", muted: "#6b2f05", accent: "#ffffff", panel: "rgba(255,255,255,0.20)", line: "rgba(29,12,0,0.18)", onAccent: "#ff5d0a" },
  paper: { watermark: 0.04, name: "Paper", bg: ["#f6f1e7", "#ebe3d3"], text: "#1a1a1a", muted: "#6f6656", accent: "#d6402b", panel: "rgba(0,0,0,0.045)", line: "rgba(0,0,0,0.12)", onAccent: "#ffffff" },
  neon: { name: "Neon", bg: ["#0a0a0a", "#161616"], text: "#f5f5f5", muted: "#8f8f8f", accent: "#c6ff3d", panel: "rgba(255,255,255,0.05)", line: "rgba(255,255,255,0.12)", onAccent: "#0a0a0a" },
};

const SANS = '"Bricolage Grotesque", system-ui, sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, monospace';

export async function ensureFonts() {
  if (!document.fonts?.load) return;
  await Promise.all([
    document.fonts.load(`800 80px ${SANS}`),
    document.fonts.load(`600 40px ${SANS}`),
    document.fonts.load(`400 40px ${SANS}`),
    document.fonts.load(`700 40px ${MONO}`),
    document.fonts.load(`500 40px ${MONO}`),
  ]).catch(() => {});
}

function font(weight, size, family = SANS) {
  return `${weight} ${Math.round(size)}px ${family}`;
}

function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

function wrap(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxW || !line) line = test;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = fitText(ctx, kept[maxLines - 1] + " " + lines.slice(maxLines).join(" "), maxW);
    return kept;
  }
  return lines.map((l) => fitText(ctx, l, maxW));
}

// Largest font size (<= max) at which text wraps into maxLines within maxW.
function fitHeadline(ctx, text, maxW, maxLines, max, min) {
  for (let size = max; size >= min; size -= 4) {
    ctx.font = font(800, size);
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = "";
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (ctx.measureText(t).width <= maxW || !line) line = t;
      else { lines.push(line); line = w; }
    }
    lines.push(line);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW)) return { size, lines };
  }
  ctx.font = font(800, min);
  return { size: min, lines: wrap(ctx, text, maxW, maxLines) };
}

// "Home vs Away" headline: each side on its own centred line with a small "vs" between.
// Both names share one size (largest that fits on one line each); very long names wrap to 2 lines.
function fitMatchup(ctx, home, away, maxW, max, min) {
  for (let size = max; size >= min; size -= 4) {
    ctx.font = font(800, size);
    if (ctx.measureText(home).width <= maxW && ctx.measureText(away).width <= maxW) return { size, home: [home], away: [away] };
  }
  ctx.font = font(800, min);
  return { size: min, home: balance2(ctx, home, maxW), away: balance2(ctx, away, maxW) };
}

// Split text into two lines of similar width (no lone last word); falls back to wrap().
function balance2(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return [text];
  const words = String(text).split(/\s+/).filter(Boolean);
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
    const wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
    if (wa <= maxW && wb <= maxW && (!best || Math.max(wa, wb) < best.w)) best = { w: Math.max(wa, wb), lines: [a, b] };
  }
  return best ? best.lines : wrap(ctx, text, maxW, 2);
}

// Eyebrow ("SPORT · COMPETITION · DATE · VENUE") that is never cut off.
// 1 line at 26px if it fits, else shrink to 21px, else 2 lines (balanced, split between
// "·" parts when possible) at 21px or 19px, else as many 18px lines as needed.
function fitEyebrow(ctx, text, maxW) {
  const set = (size) => { const spacing = size >= 24 ? 4 : size >= 21 ? 3 : 2; ctx.font = font(600, size); ctx.letterSpacing = `${spacing}px`; return spacing; };
  for (let size = 26; size >= 21; size--) {
    const spacing = set(size);
    if (ctx.measureText(text).width <= maxW) return { size, spacing, lines: [text] };
  }
  for (const size of [21, 19]) {
    const spacing = set(size);
    const parts = text.split(" · ");
    let best = null;
    for (let i = 1; i < parts.length; i++) {
      const lines = [parts.slice(0, i).join(" · ") + " ·", parts.slice(i).join(" · ")];
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if (w <= maxW && (!best || w < best.w)) best = { w, lines };
    }
    if (best) return { size, spacing, lines: best.lines };
    const two = balance2(ctx, text, maxW);
    if (two.length === 2 && two.join(" ") === text) return { size, spacing, lines: two };
  }
  // Very long text: as many 18px lines as it needs (wrap() only shortens past 6 lines).
  const spacing = set(18);
  return { size: 18, spacing, lines: wrap(ctx, text, maxW, 6) };
}

// Doubles pairs ("A / B") get one partner per line so neither name is cut off.
function sideLines(ctx, name, maxW) {
  const partners = String(name).split(/\s*\/\s*/).filter(Boolean);
  if (partners.length === 2) return partners.map((n, i) => fitText(ctx, i === 0 ? `${n} /` : n, maxW));
  return wrap(ctx, name, maxW, 2);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

// Faint top-down court for each sport, inset from the edges.
function drawCourt(ctx, W, H, t, court) {
  const x0 = 28, y0 = 28, x1 = W - 28, y1 = H - 28;
  const cw = x1 - x0, ch = y1 - y0, midY = y0 + ch / 2, midX = x0 + cw / 2;
  const line = (ax, ay, bx, by) => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); };
  ctx.save();
  ctx.strokeStyle = t.line;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 4;
  ctx.strokeRect(x0, y0, cw, ch);

  if (court === "padel") {
    // 10 m x 20 m: net across the middle, service lines 6.95 m from the net, centre service lines,
    // and heavier glass back walls that wrap 4 m down each side.
    const svc = (6.95 / 10) * (ch / 2);
    ctx.lineWidth = 6;
    line(x0, midY, x1, midY);
    ctx.lineWidth = 3;
    line(x0, midY - svc, x1, midY - svc);
    line(x0, midY + svc, x1, midY + svc);
    line(midX, midY - svc, midX, midY + svc);
    ctx.lineWidth = 10;
    ctx.globalAlpha = 0.35;
    const wall = (4 / 20) * ch;
    ctx.beginPath(); ctx.moveTo(x0, y0 + wall); ctx.lineTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + wall); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0, y1 - wall); ctx.lineTo(x0, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - wall); ctx.stroke();
  } else if (court === "pickleball") {
    // 20 ft x 44 ft: net across the middle, the 7 ft non-volley zone ("kitchen") either side,
    // and centre lines from the kitchen to each baseline.
    const kitchen = (7 / 22) * (ch / 2);
    ctx.fillStyle = t.line;
    ctx.globalAlpha = 0.08;
    ctx.fillRect(x0, midY - kitchen, cw, kitchen * 2);
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 6;
    line(x0, midY, x1, midY);
    ctx.lineWidth = 3;
    line(x0, midY - kitchen, x1, midY - kitchen);
    line(x0, midY + kitchen, x1, midY + kitchen);
    line(midX, y0, midX, midY - kitchen);
    line(midX, midY + kitchen, midX, y1);
  } else {
    // Table tennis table: border and the dashed centre (doubles) line.
    ctx.setLineDash([2, 14]);
    ctx.lineWidth = 3;
    line(midX, y0, midX, y1);
  }
  ctx.restore();
}

function drawBackground(ctx, W, H, t, court) {
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, t.bg[0]);
  g.addColorStop(1, t.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  drawCourt(ctx, W, H, t, court);

  // Soft glow in the corner, like stadium lighting.
  const r = ctx.createRadialGradient(W * 0.9, H * 0.05, 0, W * 0.9, H * 0.05, W * 0.8);
  r.addColorStop(0, hexA(t.accent, 0.22));
  r.addColorStop(1, hexA(t.accent, 0));
  ctx.fillStyle = r;
  ctx.fillRect(0, 0, W, H);
}

// QR code on a white tile (dark on light scans best whatever the theme).
function drawQr(ctx, text, x, y, size) {
  let qr;
  try {
    qr = qrcode(0, "L"); // low error correction = fewer, bigger modules; fine on a screen
    qr.addData(text);
    qr.make();
  } catch {
    return;
  }
  const n = qr.getModuleCount();
  // Whole-pixel modules with a 2-module quiet zone, centred on the tile.
  const cell = Math.floor(size / (n + 4));
  const pad = Math.floor((size - cell * n) / 2);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 12);
  ctx.fill();
  ctx.fillStyle = "#0b1a2e";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) ctx.fillRect(x + pad + c * cell, y + pad + r * cell, cell, cell);
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function drawPolaroid(ctx, img, cx, cy, w, h, angle) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  const pad = w * 0.06;
  ctx.fillStyle = "#fbfbf8";
  roundRect(ctx, -w / 2, -h / 2, w, h, 10);
  ctx.fill();
  ctx.shadowColor = "transparent";
  const iw = w - pad * 2;
  const ih = h - pad * 2 - pad * 1.6;
  const scale = Math.max(iw / img.width, ih / img.height);
  const sw = iw / scale, sh = ih / scale;
  ctx.save();
  roundRect(ctx, -w / 2 + pad, -h / 2 + pad, iw, ih, 4);
  ctx.clip();
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, -w / 2 + pad, -h / 2 + pad, iw, ih);
  ctx.restore();
  // Piece of tape on top.
  ctx.fillStyle = "rgba(255, 236, 170, 0.75)";
  ctx.rotate(-0.05);
  ctx.fillRect(-w * 0.18, -h / 2 - 16, w * 0.36, 34);
  ctx.restore();
}

/**
 * Scoreboard grid for multi-match cards: one line per match
 * (home · result · away) followed by aligned game/set columns (G1..G5, S1..S3).
 * Games won by the match winner are bright, games they lost are dimmed.
 * Returns the y position below the grid.
 */
function drawScoreGrid(ctx, data, sport, t, x, y, w, avail) {
  const matches = data.matches;
  const n = matches.length;
  const filled = (m) => m.games.filter((g) => g.home !== null || g.away !== null);
  const units = Math.max(1, ...matches.map((m) => filled(m).length));
  const headerH = 34;

  // Row height: as roomy as the space allows, but every match on the card if at all possible.
  let rowH = Math.min(72, Math.max(34, (avail - headerH) / n));
  let shown = n;
  if (headerH + rowH * n > avail) {
    rowH = 34;
    shown = Math.max(0, Math.floor((avail - headerH - 40) / rowH));
  }
  const nameSize = Math.round(Math.min(28, Math.max(18, rowH * 0.44)));
  let gameSize = Math.round(Math.min(24, Math.max(16, rowH * 0.38)));

  // Column widths: games get exactly what their widest score needs; names share the rest.
  const gap = 14;
  const slotFor = (size) => {
    ctx.font = font(700, size, MONO);
    const widest = Math.max(...matches.flatMap((m) => filled(m).map((g) => ctx.measureText(formatUnit(sport.id, g)).width)), ctx.measureText("11-11").width);
    return Math.ceil(widest + 18);
  };
  let slotW = slotFor(gameSize);
  ctx.font = font(700, nameSize, MONO);
  const resultW = Math.ceil(ctx.measureText("3–2").width + 26);
  let nameW = (w - units * slotW - resultW - gap * 3) / 2;
  while (nameW < 170 && gameSize > 14) {
    gameSize -= 1;
    slotW = slotFor(gameSize);
    nameW = (w - units * slotW - resultW - gap * 3) / 2;
  }
  const homeRight = x + nameW;
  const resultMid = homeRight + gap + resultW / 2;
  const awayLeft = homeRight + gap + resultW + gap;
  const gamesLeft = x + w - units * slotW;

  // Header: G1 G2 … over the game columns.
  ctx.font = font(700, 17);
  ctx.letterSpacing = "2px";
  ctx.fillStyle = t.muted;
  ctx.textAlign = "center";
  for (let i = 0; i < units; i++) ctx.fillText(`${sport.abbr}${i + 1}`, gamesLeft + slotW * i + slotW / 2, y + 20);
  ctx.letterSpacing = "0px";
  ctx.textAlign = "left";
  y += headerH;

  matches.slice(0, shown).forEach((m, i) => {
    const ry = y + i * rowH;
    if (i % 2 === 0) {
      ctx.fillStyle = t.panel;
      roundRect(ctx, x, ry, w, rowH - 4, 12);
      ctx.fill();
    }
    const base = ry + (rowH - 4) / 2 + nameSize * 0.34;
    ctx.font = font(m.winner === "home" ? 800 : 400, nameSize);
    ctx.fillStyle = m.winner === "home" ? t.text : t.muted;
    ctx.textAlign = "right";
    ctx.fillText(fitText(ctx, m.home_player || "—", nameW - 16), homeRight, base);
    ctx.textAlign = "center";
    ctx.font = font(700, nameSize, MONO);
    ctx.fillStyle = t.accent;
    ctx.fillText(resultString(m) || "v", resultMid, base);
    ctx.textAlign = "left";
    ctx.font = font(m.winner === "away" ? 800 : 400, nameSize);
    ctx.fillStyle = m.winner === "away" ? t.text : t.muted;
    ctx.fillText(fitText(ctx, m.away_player || "—", nameW - 16), awayLeft, base);

    // Game/set scores in their columns.
    ctx.font = font(700, gameSize, MONO);
    ctx.textAlign = "center";
    const gBase = ry + (rowH - 4) / 2 + gameSize * 0.36;
    filled(m).forEach((g, k) => {
      const gw = g.home === null || g.away === null || g.home === g.away ? null : g.home > g.away ? "home" : "away";
      ctx.fillStyle = !m.winner || !gw ? t.muted : gw === m.winner ? t.text : t.muted;
      ctx.globalAlpha = !m.winner || gw === m.winner ? 1 : 0.75;
      ctx.fillText(formatUnit(sport.id, g), gamesLeft + slotW * k + slotW / 2, gBase);
      ctx.globalAlpha = 1;
    });
    ctx.textAlign = "left";
  });

  // Thin divider between results and the score columns.
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gamesLeft - gap / 2, y + 4);
  ctx.lineTo(gamesLeft - gap / 2, y + shown * rowH - 8);
  ctx.stroke();

  if (shown < n) {
    ctx.font = font(600, 24);
    ctx.fillStyle = t.muted;
    ctx.textAlign = "center";
    ctx.fillText(`+ ${n - shown} more match${n - shown > 1 ? "es" : ""}`, x + w / 2, y + shown * rowH + 30);
    ctx.textAlign = "left";
    return y + shown * rowH + 50;
  }
  return y + n * rowH + 20;
}

export function renderSocial(canvas, data, opts) {
  const { size = "post", theme = "midnight", title, message, footer, showPhoto = true, showGames = true, showLink = true, link, photo } = opts;
  const { w: W, h: H } = SIZES[size];
  const t = THEMES[theme] || THEMES.midnight;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.textBaseline = "alphabetic";
  const sport = sportOf(data);
  drawBackground(ctx, W, H, t, sport.court);

  // Large, faint sport watermark in the lower corner so the sport reads at a glance.
  const wm = Math.round(W * 0.62);
  ctx.save();
  ctx.globalAlpha = t.watermark ?? 0.06;
  ctx.translate(W - wm * 0.42, H - wm * 0.5);
  ctx.rotate(-0.22);
  drawSportIcon(ctx, sport.id, -wm / 2, -wm / 2, wm, t.text, t.text);
  ctx.restore();

  const P = 84;
  const story = size === "story";
  const square = size === "square";
  const single = isSingleMatch(data);
  const s = sides(data);
  let y = story ? 190 : 120;

  // Photo: small corner polaroid on post/square, larger centred one on stories.
  // The headline is centred on the card, so on post/square its width is kept
  // symmetric to stay clear of the corner photo.
  const hasPhoto = showPhoto && photo;
  let headMaxW = W - P * 2;
  let photoBottom = 0;
  if (hasPhoto && !story) {
    const pw = square ? 150 : 176, ph = pw * 1.18;
    const pcx = W - P - pw / 2 + 40, pcy = y + ph / 2 - 70;
    drawPolaroid(ctx, photo, pcx, pcy, pw, ph, 0.08);
    headMaxW = Math.round(2 * (pcx - pw / 2 - 26 - W / 2));
    photoBottom = pcy + ph / 2;
  }

  // Eyebrow (competition · date).
  // Sport badge (icon in a circle) followed by "SPORT · COMPETITION · DATE".
  const badge = 58;
  const badgeTop = y - 40;
  const meta = [sport.label, metaLine(data)].filter(Boolean).join(" · ").toUpperCase();
  // Never crop the eyebrow: shrink it a little, then break it over 2 (or 3) lines,
  // preferring breaks between the "·" parts. The block stays next to the badge.
  const textW = headMaxW - badge - 18;
  const eb = fitEyebrow(ctx, meta, textW);
  ctx.font = font(600, eb.size);
  ctx.letterSpacing = `${eb.spacing}px`;
  const blockW = Math.max(...eb.lines.map((l) => ctx.measureText(l).width));
  const lineH = Math.round(eb.size * 1.3);
  const ebH = lineH * eb.lines.length;
  const rowH = Math.max(badge, ebH);
  const gx = Math.round(W / 2 - (badge + 18 + blockW) / 2);
  const bcy = badgeTop + rowH / 2;
  ctx.fillStyle = t.panel;
  ctx.beginPath();
  ctx.arc(gx + badge / 2, bcy, badge / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  drawSportIcon(ctx, sport.id, gx + badge * 0.19, bcy - badge / 2 + badge * 0.19, badge * 0.62, t.text, t.accent);
  ctx.fillStyle = t.accent;
  ctx.textAlign = "left";
  eb.lines.forEach((l, i) => ctx.fillText(l, gx + badge + 18, bcy - ebH / 2 + i * lineH + lineH / 2 + eb.size * 0.35));
  ctx.letterSpacing = "0px";
  y = badgeTop + rowH + 6;

  // Headline, centred. "Home vs Away" titles go line by line: home, a small "vs", away.
  const headText = String(title || displayTitle(data)).trim();
  const vs = headText.split(/\s+(?:vs\.?|v\.?)\s+/i);
  // Square cards with many matches get a more compact headline so the table still fits.
  const tight = square && !single && data.matches.length > 6;
  const maxSize = story ? 104 : square ? (tight ? 58 : 76) : 88;
  ctx.textAlign = "center";
  ctx.fillStyle = t.text;
  if (vs.length === 2 && vs[0] && vs[1]) {
    const m = fitMatchup(ctx, vs[0], vs[1], headMaxW, maxSize, 44);
    const lh = m.size * 1.04;
    ctx.font = font(800, m.size);
    for (const line of m.home) { y += lh; ctx.fillText(line, W / 2, y); }
    // Small "vs" between two short accent rules.
    const vsSize = Math.max(tight ? 22 : 26, Math.round(m.size * 0.36));
    y += tight ? vsSize * 0.9 + m.size * 0.16 : vsSize + m.size * 0.28;
    ctx.font = font(700, vsSize);
    ctx.fillStyle = t.muted;
    ctx.letterSpacing = "3px";
    ctx.fillText("VS", W / 2 + 1.5, y);
    ctx.letterSpacing = "0px";
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    const ry = y - vsSize * 0.36, gap = vsSize * 1.4, len = Math.min(70, m.size * 0.7);
    ctx.beginPath();
    ctx.moveTo(W / 2 - gap - len, ry); ctx.lineTo(W / 2 - gap, ry);
    ctx.moveTo(W / 2 + gap, ry); ctx.lineTo(W / 2 + gap + len, ry);
    ctx.stroke();
    ctx.lineCap = "butt";
    y += tight ? 0 : m.size * 0.12;
    ctx.font = font(800, m.size);
    ctx.fillStyle = t.text;
    for (const line of m.away) { y += lh; ctx.fillText(line, W / 2, y); }
  } else {
    const head = fitHeadline(ctx, headText, headMaxW, 3, maxSize, 48);
    ctx.font = font(800, head.size);
    for (const line of head.lines) {
      y += head.size * 1.02;
      ctx.fillText(line, W / 2, y);
    }
  }
  ctx.textAlign = "left";
  y += tight ? 24 : square ? 34 : 50;
  if (photoBottom) y = Math.max(y, photoBottom + 24);

  // Score block (shorter when there are many matches to list). Tournament results have
  // no two sides, so they skip it and the match list gets the room.
  const dense = !single && data.matches.length > 6;
  if (s) {
    // Score block (shorter when there are many matches to list).
    const blockH = square ? (dense ? 150 : 190) : dense && !story ? 180 : 230;
    ctx.fillStyle = t.panel;
    roundRect(ctx, P, y, W - P * 2, blockH, 28);
    ctx.fill();
    const hs = s.homeScore ?? "–", as = s.awayScore ?? "–";
    const homeWins = s.homeScore !== null && s.awayScore !== null && s.homeScore > s.awayScore;
    const awayWins = s.homeScore !== null && s.awayScore !== null && s.awayScore > s.homeScore;
    const numSize = Math.round(blockH * 0.64);
    const cy = y + blockH / 2;
    ctx.textAlign = "center";
    ctx.font = font(700, numSize, MONO);
    ctx.fillStyle = homeWins ? t.accent : t.text;
    ctx.fillText(String(hs), W / 2 - 110, cy + numSize * 0.36);
    ctx.fillStyle = awayWins ? t.accent : t.text;
    ctx.fillText(String(as), W / 2 + 110, cy + numSize * 0.36);
    ctx.fillStyle = t.muted;
    ctx.font = font(500, numSize * 0.6, MONO);
    ctx.fillText("–", W / 2, cy + numSize * 0.22);
    const nameW = W / 2 - 190 - P - 24;
    // Shrink the side names together (down to 26px) until every line fits without an ellipsis.
    let nameSize = square ? 34 : 40;
    const partnerLines = (n) => String(n).split(/\s*\/\s*/).map((x, i, a) => (a.length === 2 && i === 0 ? `${x} /` : x));
    const longest = [...partnerLines(s.home), ...partnerLines(s.away)];
    while (nameSize > 26) {
      ctx.font = font(800, nameSize);
      if (longest.every((l) => ctx.measureText(l).width <= nameW || l.includes(" ") && !/\//.test(s.home + s.away))) break;
      nameSize -= 2;
    }
    ctx.font = font(800, nameSize);
    ctx.textAlign = "left";
    ctx.fillStyle = homeWins ? t.text : t.muted;
    const homeLines = sideLines(ctx, s.home, nameW);
    homeLines.forEach((l, i) => ctx.fillText(l, P + 34, cy + (i - (homeLines.length - 1) / 2) * nameSize * 1.1 + nameSize * 0.35));
    ctx.textAlign = "right";
    ctx.fillStyle = awayWins ? t.text : t.muted;
    const awayLines = sideLines(ctx, s.away, nameW);
    awayLines.forEach((l, i) => ctx.fillText(l, W - P - 34, cy + (i - (awayLines.length - 1) / 2) * nameSize * 1.1 + nameSize * 0.35));
    ctx.textAlign = "left";
    if (homeWins || awayWins) {
      ctx.fillStyle = t.accent;
      ctx.font = font(800, 20);
      const label = "WIN";
      const lw = ctx.measureText(label).width + 28;
      const lx = homeWins ? P + 34 : W - P - 34 - lw;
      roundRect(ctx, lx, y + 22, lw, 34, 17);
      ctx.fill();
      ctx.fillStyle = t.onAccent;
      ctx.fillText(label, lx + 14, y + 46);
    }
    y += blockH + (dense ? 24 : 34);
  }

  // Bottom area reserved for message, story photo and footer.
  // With a public link the footer is one row: message and hashtags on the left, the QR code
  // in the middle and the site name on the right. Without one, the message sits above the footer.
  const linkOn = !!(showLink && link);
  const qrSize = 132; // 4 px per module for a 29-module code plus quiet zone
  const qrTop = H - P + 12 - qrSize;
  const qx = Math.round(W / 2 - qrSize / 2);
  const sideW = qx - 28 - P; // width of the column left of the QR code
  const footerH = 70;
  const storyPhotoH = hasPhoto && story ? 440 : 0;
  let msgLines, msgH, msgBottom, bottomLimit, sideTop = qrTop;
  if (linkOn) {
    ctx.font = font(600, 28);
    msgLines = message ? wrap(ctx, message, sideW - 24, 4) : [];
    const sideH = msgLines.length ? msgLines.length * 36 + 18 + 30 : 0;
    // Centre the left column on the QR code; if it's taller, let it grow upwards.
    sideTop = Math.min(qrTop, qrTop + qrSize / 2 - sideH / 2);
    msgH = 0;
    msgBottom = sideTop;
    bottomLimit = Math.min(qrTop, sideTop) - 20 - storyPhotoH;
  } else {
    ctx.font = font(600, 34);
    msgLines = message ? wrap(ctx, message, W - P * 2 - 40, 3) : [];
    msgH = msgLines.length ? msgLines.length * 46 + 30 : 0;
    msgBottom = H - P - footerH;
    bottomLimit = msgBottom - msgH - storyPhotoH - (msgH ? 20 : 0);
  }

  // Match list (or game-by-game chips for a single match).
  if (single) {
    const m = data.matches[0];
    const games = m.games.filter((g) => g.home !== null || g.away !== null);
    if (showGames && games.length) {
      const chipH = story ? 200 : 170;
      // Centre the game strip in the free space so short cards don't look empty.
      y += Math.max(0, (bottomLimit - y - chipH - 40) / 2);
      ctx.font = font(600, 22);
      ctx.fillStyle = t.muted;
      ctx.letterSpacing = "3px";
      ctx.textAlign = "center";
      ctx.fillText(`${sport.unit.toUpperCase()} BY ${sport.unit.toUpperCase()}`, W / 2, y + 4);
      ctx.letterSpacing = "0px";
      y += 30;
      const gap = 16;
      const chipW = Math.min(180, (W - P * 2 - gap * (games.length - 1)) / games.length);
      const x0 = (W - (chipW * games.length + gap * (games.length - 1))) / 2;
      games.forEach((g, i) => {
        const x = x0 + i * (chipW + gap);
        const homeWon = (g.home ?? 0) > (g.away ?? 0);
        ctx.fillStyle = t.panel;
        roundRect(ctx, x, y, chipW, chipH, 22);
        ctx.fill();
        ctx.font = font(500, 22);
        ctx.fillStyle = t.muted;
        ctx.fillText(`${sport.unit.toUpperCase()} ${i + 1}`, x + chipW / 2, y + 40);
        ctx.font = font(700, Math.min(50, chipW / 3.3), MONO);
        ctx.fillStyle = t.text;
        const main = `${g.home ?? "?"}-${g.away ?? "?"}`;
        if (sport.id === "padel" && g.tiebreak !== null && g.tiebreak !== undefined) {
          // Padel tiebreak: small superscript loser points, e.g. 7-6⁽⁵⁾.
          const mw = ctx.measureText(main).width;
          const supSize = Math.round(Math.min(50, chipW / 3.3) * 0.5);
          ctx.font = font(700, supSize, MONO);
          const sup = `(${g.tiebreak})`;
          const sw = ctx.measureText(sup).width;
          const left = x + chipW / 2 - (mw + sw) / 2;
          ctx.textAlign = "left";
          ctx.fillText(sup, left + mw + 2, y + chipH * 0.62 - supSize * 0.9);
          ctx.font = font(700, Math.min(50, chipW / 3.3), MONO);
          ctx.fillText(main, left, y + chipH * 0.62);
          ctx.textAlign = "center";
        } else {
          ctx.fillText(main, x + chipW / 2, y + chipH * 0.62);
        }
        ctx.fillStyle = homeWon ? t.accent : t.muted;
        roundRect(ctx, x + chipW / 2 - 24, y + chipH - 34, 48, 6, 3);
        ctx.fill();
      });
      ctx.textAlign = "left";
      y += chipH + 30;
    }
  } else if (data.matches.length) {
    const avail = bottomLimit - y;
    if (showGames) {
      y = drawScoreGrid(ctx, data, sport, t, P, y, W - P * 2, avail);
    } else {
      // Names and match results only.
      const n = data.matches.length;
      let rowH = Math.min(64, Math.max(36, avail / n));
      let shown = n;
      if (rowH * n > avail) {
        rowH = 36;
        shown = Math.max(0, Math.floor(avail / rowH) - 1);
      }
      const nameSize = Math.min(28, rowH * 0.52);
      const colW = (W - P * 2 - 150) / 2;
      data.matches.slice(0, shown).forEach((m, i) => {
        const ry = y + i * rowH;
        if (i % 2 === 0) {
          ctx.fillStyle = t.panel;
          roundRect(ctx, P, ry, W - P * 2, rowH - 6, 14);
          ctx.fill();
        }
        const mid = ry + rowH / 2 + nameSize * 0.32 - 3;
        ctx.font = font(m.winner === "home" ? 800 : 400, nameSize);
        ctx.fillStyle = m.winner === "home" ? t.text : t.muted;
        ctx.textAlign = "right";
        ctx.fillText(fitText(ctx, m.home_player || "—", colW - 24), P + colW, mid);
        ctx.textAlign = "left";
        ctx.font = font(m.winner === "away" ? 800 : 400, nameSize);
        ctx.fillStyle = m.winner === "away" ? t.text : t.muted;
        ctx.fillText(fitText(ctx, m.away_player || "—", colW - 24), W - P - colW, mid);
        ctx.textAlign = "center";
        ctx.font = font(700, nameSize, MONO);
        ctx.fillStyle = t.accent;
        ctx.fillText(resultString(m) || "v", W / 2, mid);
        ctx.textAlign = "left";
      });
      if (shown < n) {
        ctx.font = font(600, 24);
        ctx.fillStyle = t.muted;
        ctx.textAlign = "center";
        ctx.fillText(`+ ${n - shown} more match${n - shown > 1 ? "es" : ""}`, W / 2, y + shown * rowH + 30);
        ctx.textAlign = "left";
      }
      y += Math.min(n, shown + (shown < n ? 1 : 0)) * rowH + 20;
    }
  }

  // Story: large photo between results and message.
  if (hasPhoto && story) {
    const ph = 400, pw = ph / 1.18;
    const top = Math.max(y + 10, msgBottom - msgH - (msgH ? 20 : 0) - ph - 20);
    drawPolaroid(ctx, photo, W / 2, top + ph / 2, pw, ph, -0.04);
  }

  // Message as a quote with an accent bar.
  if (msgLines.length && !linkOn) {
    let my = msgBottom - msgH;
    ctx.fillStyle = t.accent;
    roundRect(ctx, P, my, 8, msgH - 20, 4);
    ctx.fill();
    ctx.font = font(600, 34);
    ctx.fillStyle = t.text;
    msgLines.forEach((l, i) => ctx.fillText(l, P + 32, my + 38 + i * 46));
  }

  // Footer: hashtags left, QR code centred (when the card has a public link), site name right.
  let fy = H - P + 6;
  if (linkOn) {
    drawQr(ctx, link, qx, qrTop, qrSize);
    const mid = qrTop + qrSize / 2;
    fy = Math.round(mid + 10); // site name baseline, visually centred on the code
    if (msgLines.length) {
      // Message (with its accent bar) and, under it, the hashtags on one line.
      ctx.fillStyle = t.accent;
      roundRect(ctx, P, sideTop + 4, 6, msgLines.length * 36 - 4, 3);
      ctx.fill();
      ctx.font = font(600, 28);
      ctx.fillStyle = t.text;
      msgLines.forEach((l, i) => ctx.fillText(l, P + 24, sideTop + 30 + i * 36));
      ctx.font = font(500, 22);
      ctx.fillStyle = t.muted;
      ctx.fillText(fitText(ctx, footer || "", sideW), P, sideTop + msgLines.length * 36 + 18 + 26);
    } else {
      ctx.fillStyle = t.muted;
      // One line if it fits at a slightly smaller size, otherwise two lines.
      ctx.font = font(500, 22);
      if (ctx.measureText(footer || "").width > sideW) ctx.font = font(500, 24);
      const tags = wrap(ctx, footer || "", sideW, 2);
      const lh = 32;
      const first = Math.round(mid + 9 - ((tags.length - 1) * lh) / 2);
      tags.forEach((l, i) => ctx.fillText(fitText(ctx, l, sideW), P, first + i * lh));
    }
  } else {
    ctx.font = font(500, 24);
    ctx.fillStyle = t.muted;
    ctx.fillText(fitText(ctx, footer || "", W - P * 2 - 290), P, fy);
  }
  const brandRight = W - P;
  // Brand and web address in one: "SnapScoreCard" bold, ".xyz" muted, right-aligned.
  ctx.textAlign = "left";
  ctx.font = font(800, 28);
  const brand = "SnapScoreCard";
  const bw = ctx.measureText(brand).width;
  ctx.font = font(600, 28);
  const tld = SITE_HOST.slice(SITE_HOST.indexOf("."));
  const tw = ctx.measureText(tld).width;
  const bx = brandRight - bw - tw;
  ctx.font = font(800, 28);
  ctx.fillStyle = t.text;
  ctx.fillText(brand, bx, fy);
  ctx.font = font(600, 28);
  ctx.fillStyle = t.muted;
  ctx.fillText(tld, bx + bw, fy);
  ctx.fillStyle = t.accent;
  ctx.beginPath();
  ctx.arc(bx - 18, fy - 10, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = "left";
}
