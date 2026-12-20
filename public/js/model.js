// Scorecard data helpers shared by the editor, exporters, social renderer and server.
import { SPORT_IDS, formatUnit, sportOf, unitWinner } from "./sports.js";

export function normalize(raw = {}) {
  const num = (v) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  const str = (v) => (v === null || v === undefined ? "" : String(v));
  const matches = Array.isArray(raw.matches) ? raw.matches : [];
  return {
    // League/team match (two sides with an overall score), tournament/event results
    // (many matches, no two teams) or a single match. Older cards are inferred.
    event_type: EVENT_TYPES.includes(raw.event_type)
      ? raw.event_type
      : matches.length === 1 && !raw.home_team && !raw.away_team ? "single" : "team",
    // Cards saved before multi-sport support were all table tennis.
    sport: SPORT_IDS.includes(raw.sport) ? raw.sport : "table_tennis",
    sport_confidence: raw.sport_confidence === "low" ? "low" : "high",
    points_to: num(raw.points_to) || 0,
    title: str(raw.title),
    competition: str(raw.competition),
    date: str(raw.date),
    venue: str(raw.venue),
    format: ["singles", "doubles", "team", "unknown"].includes(raw.format) ? raw.format : "unknown",
    home_team: str(raw.home_team),
    away_team: str(raw.away_team),
    home_score: num(raw.home_score),
    away_score: num(raw.away_score),
    notes: str(raw.notes),
    uncertain_fields: Array.isArray(raw.uncertain_fields) ? raw.uncertain_fields.map(String) : [],
    matches: matches.map((m) => ({
      label: str(m.label),
      home_player: str(m.home_player),
      away_player: str(m.away_player),
      games: (Array.isArray(m.games) ? m.games : []).map((g) => ({
        home: num(g?.home),
        away: num(g?.away),
        tiebreak: num(g?.tiebreak),
      })),
      home_games_won: num(m.home_games_won),
      away_games_won: num(m.away_games_won),
      winner: m.winner === "home" || m.winner === "away" ? m.winner : null,
    })),
  };
}

export const EVENT_TYPES = ["team", "tournament", "single"];

export function emptyMatch() {
  return { label: "", home_player: "", away_player: "", games: [], home_games_won: null, away_games_won: null, winner: null };
}

// Recompute games/sets won, winners and the overall score from the scores the user sees.
export function recalc(d) {
  for (const m of d.matches) {
    let h = 0, a = 0;
    for (const g of m.games) {
      const w = unitWinner(g);
      if (w === "home") h++;
      else if (w === "away") a++;
    }
    if (h + a > 0) {
      m.home_games_won = h;
      m.away_games_won = a;
      m.winner = h > a ? "home" : a > h ? "away" : null;
    }
  }
  const decided = d.matches.filter((m) => m.winner);
  if (decided.length && hasTeams(d)) {
    d.home_score = decided.filter((m) => m.winner === "home").length;
    d.away_score = decided.filter((m) => m.winner === "away").length;
  }
  return d;
}

export function isSingleMatch(d) {
  if (d.event_type) return d.event_type === "single" && d.matches.length > 0;
  return d.matches.length === 1 && !d.home_team && !d.away_team;
}

/** Tournament/event results: matches between different players, no overall home–away score. */
export function isTournament(d) {
  return d.event_type === "tournament" || (d.event_type === "single" && !d.matches.length);
}

/** Two teams with an overall score (league fixture, team match). */
export function hasTeams(d) {
  return !isTournament(d) && !isSingleMatch(d);
}

/** Column names for the two sides of each match. */
export function sideLabels(d) {
  if (hasTeams(d)) return ["Home", "Away"];
  return d.format === "doubles" ? ["Pair 1", "Pair 2"] : ["Player 1", "Player 2"];
}

/** The two sides and overall score, or null for tournament results (no two sides). */
export function sides(d) {
  if (isTournament(d)) return null;
  if (isSingleMatch(d)) {
    const m = d.matches[0];
    return {
      home: m.home_player || "Player 1",
      away: m.away_player || "Player 2",
      homeScore: m.home_games_won,
      awayScore: m.away_games_won,
    };
  }
  return {
    home: d.home_team || "Home",
    away: d.away_team || "Away",
    homeScore: d.home_score,
    awayScore: d.away_score,
  };
}

export function displayTitle(d) {
  if (d.title) return d.title;
  const s = sides(d);
  if (!s) return d.competition || "Tournament results";
  return `${s.home} vs ${s.away}`;
}

export function gameString(m, sep = "-", sportId = "table_tennis") {
  return m.games
    .filter((g) => g.home !== null || g.away !== null)
    .map((g) => formatUnit(sportId, g, sep))
    .join("  ");
}

export function resultString(m) {
  if (m.home_games_won === null && m.away_games_won === null) return "";
  return `${m.home_games_won ?? "?"}–${m.away_games_won ?? "?"}`;
}

export function metaLine(d) {
  return [d.competition, d.date, d.venue].filter(Boolean).join(" · ");
}

export function sportLabel(d) {
  return sportOf(d).label;
}

export function slug(d) {
  return (displayTitle(d) || "scorecard").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "scorecard";
}
