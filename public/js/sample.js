// Demo data plus a drawn "photo" of each scorecard, so the app can be tried without an API key.
import { formatUnit } from "./sports.js";

function build(meta, rows) {
  const matches = rows.map(([label, home_player, away_player, games]) => {
    const g = games.map(([home, away, tiebreak = null]) => ({ home, away, tiebreak }));
    const h = g.filter((x) => x.home > x.away).length;
    const a = g.length - h;
    return { label, home_player, away_player, games: g, home_games_won: h, away_games_won: a, winner: h > a ? "home" : "away" };
  });
  const team = meta.home_team && meta.away_team;
  return {
    sport_confidence: "high",
    points_to: 0,
    notes: "",
    uncertain_fields: [],
    ...meta,
    home_score: team ? matches.filter((m) => m.winner === "home").length : null,
    away_score: team ? matches.filter((m) => m.winner === "away").length : null,
    matches,
  };
}

export const SAMPLES = {
  table_tennis: build(
    {
      sport: "table_tennis",
      title: "Riverside A vs Hilltop B",
      competition: "Division 2 League",
      date: "2026-11-24",
      venue: "Riverside Sports Hall",
      format: "team",
      home_team: "Riverside A",
      away_team: "Hilltop B",
      notes: "Captains: J. Patel / M. Okafor",
      uncertain_fields: ["Match 7 game 4 away score (smudged)"],
    },
    [
      ["A v X", "Jay Patel", "Mia Okafor", [[11, 7], [9, 11], [11, 5], [11, 8]]],
      ["B v Y", "Sam Lee", "Tom Grant", [[8, 11], [11, 9], [7, 11], [9, 11]]],
      ["C v Z", "Ana Costa", "Raj Mehta", [[11, 6], [11, 4], [11, 9]]],
      ["A v Y", "Jay Patel", "Tom Grant", [[11, 9], [12, 10], [11, 7]]],
      ["C v X", "Ana Costa", "Mia Okafor", [[5, 11], [11, 8], [9, 11], [11, 13]]],
      ["B v Z", "Sam Lee", "Raj Mehta", [[11, 8], [6, 11], [11, 9], [11, 6]]],
      ["B v X", "Sam Lee", "Mia Okafor", [[11, 13], [11, 6], [8, 11], [11, 9], [7, 11]]],
      ["A v Z", "Jay Patel", "Raj Mehta", [[11, 3], [11, 8], [11, 6]]],
      ["C v Y", "Ana Costa", "Tom Grant", [[9, 11], [11, 7], [11, 9], [11, 5]]],
      ["Doubles", "Patel / Costa", "Okafor / Grant", [[9, 11], [11, 8], [6, 11], [10, 12]]],
    ]
  ),
  padel: build(
    {
      sport: "padel",
      title: "Club Padel Cup Final",
      competition: "Winter Club Cup",
      date: "2026-11-22",
      venue: "Court 1, Bayview Padel Club",
      format: "doubles",
      home_team: "",
      away_team: "",
      notes: "Golden point used",
    },
    [["Final", "Lucía Romero / Ben Carter", "Sofia Ricci / Dan Moore", [[6, 4], [6, 7, 5], [7, 6, 4]]]]
  ),
  pickleball: build(
    {
      sport: "pickleball",
      title: "Dinkers vs Kitchen Kings",
      competition: "Autumn Ladder League",
      date: "2026-11-21",
      venue: "Maple Park Courts",
      format: "team",
      home_team: "Dinkers",
      away_team: "Kitchen Kings",
      points_to: 11,
      notes: "Rally scoring to 11, win by 2",
    },
    [
      ["Women's", "Kim / Alvarez", "Brooks / Chen", [[11, 7], [8, 11], [11, 9]]],
      ["Men's", "Osei / Grant", "Novak / Price", [[11, 13], [9, 11]]],
      ["Mixed 1", "Kim / Osei", "Chen / Novak", [[11, 4], [11, 8]]],
      ["Mixed 2", "Alvarez / Grant", "Brooks / Price", [[7, 11], [11, 6], [11, 9]]],
    ]
  ),
};

// Kept for older imports.
export const SAMPLE = SAMPLES.table_tennis;

const HEADINGS = {
  table_tennis: "DIVISION 2 — MATCH SCORECARD",
  padel: "PADEL CLUB CUP — RESULT CARD",
  pickleball: "PICKLEBALL LADDER — SCORECARD",
};

export function drawSamplePhoto(sample = SAMPLE) {
  const W = 1200, H = 1600;
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = c.getContext("2d");
  const hand = (size, weight = 600) => `${weight} ${size}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`;
  // Table surface behind the paper.
  ctx.fillStyle = "#3b2a1e";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-0.025);
  ctx.translate(-W / 2, -H / 2);
  ctx.shadowColor = "rgba(0,0,0,.5)";
  ctx.shadowBlur = 40;
  ctx.fillStyle = "#fbfaf4";
  ctx.fillRect(70, 60, W - 140, H - 120);
  ctx.shadowColor = "transparent";

  ctx.fillStyle = "#111";
  ctx.font = "bold 42px Georgia, serif";
  ctx.fillText(HEADINGS[sample.sport] || HEADINGS.table_tennis, 120, 150);
  ctx.font = "26px Georgia, serif";
  ctx.fillText("Home:", 120, 210);
  ctx.fillText("Away:", 640, 210);
  ctx.fillText("Venue:", 120, 260);
  ctx.fillText("Date:", 640, 260);
  ctx.font = hand(28);
  ctx.fillStyle = "#1d3a8a";
  const m0 = sample.matches[0];
  ctx.fillText(sample.home_team || m0.home_player, 215, 210, 400);
  ctx.fillText(sample.away_team || m0.away_player, 730, 210, 360);
  ctx.fillText(sample.venue.split(",")[0], 215, 260, 400);
  ctx.fillText(sample.date.split("-").reverse().join("/").replace(/^(\d\d\/\d\d\/)20/, "$1"), 720, 260);

  const units = Math.max(3, ...sample.matches.map((m) => m.games.length));
  const top = 310;
  const rowH = Math.min(104, Math.floor((H - 420 - top) / (sample.matches.length + 1)));
  const x0 = 110, xEnd = W - 110;
  const fixed = [x0, 250, 470];
  const unitW = (xEnd - 80 - 690) / units;
  const cols = [...fixed, ...Array.from({ length: units }, (_, i) => 690 + i * unitW), xEnd - 80, xEnd];
  ctx.strokeStyle = "#555";
  ctx.lineWidth = 2;
  ctx.font = "bold 22px Georgia, serif";
  ctx.fillStyle = "#111";
  const unitHead = sample.sport === "padel" ? "Set " : "G";
  ["Match", "Home", "Away", ...Array.from({ length: units }, (_, i) => `${unitHead}${i + 1}`), "Res"].forEach((h, i) =>
    ctx.fillText(h, cols[i] + 8, top + 36)
  );
  const bottom = top + 56 + sample.matches.length * rowH;
  ctx.beginPath(); ctx.moveTo(x0, top); ctx.lineTo(xEnd, top); ctx.stroke();
  for (let r = 0; r <= sample.matches.length; r++) {
    const yy = top + 56 + r * rowH;
    ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(xEnd, yy); ctx.stroke();
  }
  cols.forEach((cx) => { ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, bottom); ctx.stroke(); });

  sample.matches.forEach((m, r) => {
    const yy = top + 56 + r * rowH + rowH * 0.6;
    ctx.fillStyle = "#111";
    ctx.font = "22px Georgia, serif";
    ctx.fillText(m.label, cols[0] + 8, yy, 130);
    ctx.fillStyle = "#1d3a8a";
    const names = (s) => s.split(" / ");
    ctx.font = hand(m.home_player.includes("/") ? 19 : 24);
    names(m.home_player).forEach((n, k, a) => ctx.fillText(n, cols[1] + 8, yy + (k - (a.length - 1) / 2) * 26, 205));
    names(m.away_player).forEach((n, k, a) => ctx.fillText(n, cols[2] + 8, yy + (k - (a.length - 1) / 2) * 26, 205));
    ctx.font = hand(20);
    m.games.forEach((g, i) => ctx.fillText(formatUnit(sample.sport, g), cols[3 + i] + 6, yy, unitW - 10));
    ctx.font = hand(24, 700);
    ctx.fillText(`${m.home_games_won}-${m.away_games_won}`, cols[3 + units] + 6, yy);
  });
  ctx.fillStyle = "#b91c1c";
  ctx.font = hand(44, 700);
  const final = sample.home_score !== null
    ? `Final: ${sample.home_score} – ${sample.away_score}`
    : `Winners: ${sample.matches[0][sample.matches[0].winner === "home" ? "home_player" : "away_player"]}`;
  ctx.fillText(final, 120, H - 130, W - 240);
  ctx.restore();
  return c.toDataURL("image/jpeg", 0.85);
}
