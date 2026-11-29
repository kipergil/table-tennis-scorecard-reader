// Demo data plus a drawn "photo" of the sheet, so the app can be tried without an API key.
export const SAMPLE = {
  title: "Riverside A vs Hilltop B",
  competition: "Division 2 League",
  date: "2026-11-24",
  venue: "Riverside Sports Hall",
  format: "team",
  home_team: "Riverside A",
  away_team: "Hilltop B",
  home_score: 6,
  away_score: 4,
  notes: "Captains: J. Patel / M. Okafor",
  uncertain_fields: ["Match 7 game 4 away score (smudged)"],
  matches: [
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
  ].map(([label, home_player, away_player, games]) => {
    const g = games.map(([home, away]) => ({ home, away }));
    const h = g.filter((x) => x.home > x.away).length;
    const a = g.length - h;
    return { label, home_player, away_player, games: g, home_games_won: h, away_games_won: a, winner: h > a ? "home" : "away" };
  }),
};

export function drawSamplePhoto() {
  const W = 1200, H = 1600;
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = c.getContext("2d");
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
  ctx.font = "bold 44px Georgia, serif";
  ctx.fillText("DIVISION 2 — MATCH SCORECARD", 120, 150);
  ctx.font = "26px Georgia, serif";
  ctx.fillText("Home: ", 120, 210);
  ctx.fillText("Away: ", 640, 210);
  ctx.fillText("Venue:", 120, 260);
  ctx.fillText("Date:", 640, 260);
  const hand = '600 30px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
  ctx.font = hand;
  ctx.fillStyle = "#1d3a8a";
  ctx.fillText("Riverside A", 215, 210);
  ctx.fillText("Hilltop B", 730, 210);
  ctx.fillText("Riverside SH", 215, 260);
  ctx.fillText("24/11/26", 720, 260);

  const top = 310, rowH = 104, x0 = 110;
  const cols = [x0, 250, 470, 690, 760, 830, 900, 970, 1040, 1090];
  ctx.strokeStyle = "#555";
  ctx.lineWidth = 2;
  ctx.font = "bold 22px Georgia, serif";
  ctx.fillStyle = "#111";
  ["Set", "Home", "Away", "1", "2", "3", "4", "5", "Res"].forEach((h, i) => ctx.fillText(h, cols[i] + 10, top + 36));
  for (let r = 0; r <= SAMPLE.matches.length; r++) {
    const yy = top + 56 + r * rowH;
    ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(W - 110, yy); ctx.stroke();
  }
  cols.forEach((cx) => {
    ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, top + 56 + SAMPLE.matches.length * rowH); ctx.stroke();
  });
  ctx.beginPath(); ctx.moveTo(x0, top); ctx.lineTo(W - 110, top); ctx.stroke();

  SAMPLE.matches.forEach((m, r) => {
    const yy = top + 56 + r * rowH + 62;
    ctx.fillStyle = "#111";
    ctx.font = "22px Georgia, serif";
    ctx.fillText(m.label, cols[0] + 10, yy);
    ctx.fillStyle = "#1d3a8a";
    ctx.font = '600 24px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
    ctx.fillText(m.home_player, cols[1] + 8, yy);
    ctx.fillText(m.away_player, cols[2] + 8, yy);
    ctx.font = '600 20px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
    m.games.forEach((g, i) => ctx.fillText(`${g.home}-${g.away}`, cols[3 + i] + 4, yy));
    ctx.font = '700 24px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
    ctx.fillText(`${m.home_games_won}-${m.away_games_won}`, cols[8] + 4, yy);
  });
  ctx.fillStyle = "#b91c1c";
  ctx.font = '700 46px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
  ctx.fillText("Final: 6 – 4", 120, H - 130);
  ctx.restore();
  return c.toDataURL("image/jpeg", 0.85);
}
