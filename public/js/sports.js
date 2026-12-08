// Per-sport rules shared by the browser, the exporters and the server.
// Each match is a list of "units": games for table tennis and pickleball, sets for padel.

export const SPORT_IDS = ["table_tennis", "padel", "pickleball"];

export const SPORTS = {
  table_tennis: {
    id: "table_tennis",
    label: "Table tennis",
    unit: "Game",
    units: "Games",
    abbr: "G",
    defaultUnits: 5,
    hashtags: "#tabletennis #pingpong",
    court: "table",
  },
  padel: {
    id: "padel",
    label: "Padel",
    unit: "Set",
    units: "Sets",
    abbr: "S",
    defaultUnits: 3,
    hashtags: "#padel #padeltennis",
    court: "padel",
  },
  pickleball: {
    id: "pickleball",
    label: "Pickleball",
    unit: "Game",
    units: "Games",
    abbr: "G",
    defaultUnits: 3,
    hashtags: "#pickleball #dinkresponsibly",
    court: "pickleball",
  },
};

export function sportOf(d) {
  return SPORTS[d?.sport] || SPORTS.table_tennis;
}

const filled = (g) => g && g.home !== null && g.away !== null;

/** "home" | "away" | null for one game/set. */
export function unitWinner(g) {
  if (!filled(g) || g.home === g.away) return null;
  return g.home > g.away ? "home" : "away";
}

/**
 * Returns a short reason when a game/set score can't be right under the sport's rules,
 * or null when it looks valid (or is incomplete).
 */
export function unitProblem(sportId, g, pointsTo = 0) {
  if (!filled(g)) return null;
  const w = Math.max(g.home, g.away);
  const l = Math.min(g.home, g.away);
  if (g.home < 0 || g.away < 0) return "scores can't be negative";
  if (w === l) return "a game can't end level";

  if (sportId === "padel") {
    if (w === 6 && l <= 4) return null;
    if (w === 7 && (l === 5 || l === 6)) return null;
    // Deciding match tiebreak ("super tiebreak") written as a set: first to 10, win by 2.
    if (w >= 10 && (w === 10 ? l <= 8 : w - l === 2)) return null;
    return `${w}-${l} isn't a valid padel set`;
  }

  const target = sportId === "pickleball" ? pointsTo || 11 : 11;
  if (w === target && l <= target - 2) return null;
  if (w > target && w - l === 2) return null;
  const name = sportId === "pickleball" ? `pickleball game to ${target}` : "table tennis game";
  return `${w}-${l} isn't a valid ${name} (win by 2)`;
}

/** "11-7", or for padel tiebreak sets "7-6(5)". */
export function formatUnit(sportId, g, sep = "-") {
  if (!g || (g.home === null && g.away === null)) return "";
  const base = `${g.home ?? "?"}${sep}${g.away ?? "?"}`;
  if (sportId === "padel" && g.tiebreak !== null && g.tiebreak !== undefined) return `${base}(${g.tiebreak})`;
  return base;
}

/** Problems across a whole scorecard, as human-readable lines for the review panel. */
export function scorecardProblems(d) {
  const s = sportOf(d);
  const out = [];
  d.matches.forEach((m, i) => {
    m.games.forEach((g, j) => {
      const p = unitProblem(s.id, g, d.points_to);
      if (p) out.push({ match: i, unit: j, text: `${m.label || `Match ${i + 1}`}, ${s.unit.toLowerCase()} ${j + 1}: ${p}` });
    });
  });
  return out;
}
