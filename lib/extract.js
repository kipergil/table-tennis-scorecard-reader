// Reads a photo of a table tennis, padel or pickleball scorecard with Claude vision and
// returns structured JSON that the frontend can edit, export and turn into a social card.
import Anthropic from "@anthropic-ai/sdk";
import { SPORT_IDS } from "../public/js/sports.js";

// Sonnet 5.5 at low effort read the test cards as accurately as Opus 5.5 at medium,
// about 40% faster on a full league sheet and at half the cost per read.
const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
// Speed/quality knobs, settable per environment without a code change.
const EFFORT = process.env.CLAUDE_EFFORT || "low"; // low | medium | high
const FAST = process.env.CLAUDE_SPEED === "fast"; // fast mode: quicker output at a higher price
// Server-side refusal fallbacks exist for the Opus/Sonnet/Fable lines, not Haiku.
const FALLBACKS = !/haiku/.test(MODEL);
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_BASE64_BYTES = 7_000_000; // ~5 MB decoded, the API's per-image limit
export const MAX_PAGES = 8; // pages of a PDF read together as one scorecard

// Structured outputs allow at most 16 nullable/union-typed fields per schema, so text
// fields use "" for blank and only numbers are nullable (7 nullable fields in total).
const gameSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    home: { type: ["integer", "null"], description: "Home/left side's score in this game (points) or set (games)" },
    away: { type: ["integer", "null"], description: "Away/right side's score in this game (points) or set (games)" },
    tiebreak: {
      type: ["integer", "null"],
      description: "Padel only: tiebreak points of the side that lost the tiebreak, as written in brackets (7-6(5) -> 5). Otherwise null.",
    },
  },
  required: ["home", "away", "tiebreak"],
};

const matchSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    label: { type: "string", description: "Match/rubber label as printed, e.g. 'A v X', 'Doubles', 'Court 2', 'Match 3'" },
    home_player: { type: "string", description: "Player name, or both names joined with ' / ' for doubles" },
    away_player: { type: "string", description: "Player name, or both names joined with ' / ' for doubles" },
    games: { type: "array", items: gameSchema, description: "Games (table tennis, pickleball) or sets (padel), in order" },
    home_games_won: { type: ["integer", "null"], description: "Games won (table tennis, pickleball) or sets won (padel)" },
    away_games_won: { type: ["integer", "null"] },
    winner: { type: "string", enum: ["home", "away", "none"], description: "'none' if undecided or unreadable" },
  },
  required: ["label", "home_player", "away_player", "games", "home_games_won", "away_games_won", "winner"],
};

export const scorecardSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    is_scorecard: { type: "boolean", description: "False if the image is not a racket-sport scorecard or score sheet" },
    sport: {
      type: "string",
      enum: [...SPORT_IDS, "other"],
      description: "Which sport the card is for; 'other' for tennis, badminton, squash, etc.",
    },
    sport_confidence: {
      type: "string",
      enum: ["high", "low"],
      description: "'low' when the card could plausibly be another sport (e.g. a bare grid of 11-point games)",
    },
    points_to: {
      type: "integer",
      description: "Pickleball: points a game is played to (11, 15 or 21) if known. 0 for other sports or unknown.",
    },
    title: { type: "string", description: "Short headline, e.g. 'Riverside A vs Hilltop B'" },
    competition: { type: "string", description: "League, division, tournament or cup name" },
    date: { type: "string", description: "Date as written, ISO 8601 if unambiguous" },
    venue: { type: "string" },
    format: { type: "string", enum: ["singles", "doubles", "team", "unknown"] },
    event_type: {
      type: "string",
      enum: ["team", "tournament", "single"],
      description: "team: two clubs/teams play each other with an overall result (league fixture). tournament: results of several matches between different players or pairs, with no two teams. single: one match.",
    },
    home_team: { type: "string" },
    away_team: { type: "string" },
    home_score: { type: ["integer", "null"], description: "Overall team result for home (matches/rubbers won)" },
    away_score: { type: ["integer", "null"] },
    matches: { type: "array", items: matchSchema },
    notes: { type: "string", description: "Anything else written on the card (signatures, umpire, comments)" },
    uncertain_fields: {
      type: "array",
      items: { type: "string" },
      description: "Human-readable list of values that were hard to read, e.g. 'Match 4 game 3 away score'",
    },
  },
  required: [
    "is_scorecard", "sport", "sport_confidence", "points_to", "title", "competition", "date", "venue", "format", "event_type",
    "home_team", "away_team", "home_score", "away_score", "matches", "notes", "uncertain_fields",
  ],
};

const SYSTEM = `You transcribe photos of racket-sport scorecards (league team sheets, tournament match cards, umpire sheets, handwritten or printed) into structured data. Supported sports: table tennis, padel and pickleball.

General rules:
- Transcribe exactly what is written. Never invent players, scores or dates. Use an empty string for blank or illegible text and null for blank or illegible numbers, and list anything illegible in uncertain_fields.
- "home" is the left/first-listed side, "away" the right/second-listed side.
- Each individual match (rubber, court, or pairing) is one entry in matches, with every game or set in order.
- For doubles, write both names of a pair in one field joined with " / ".
- If games/sets won or the winner are not written but the scores are clear, derive them using the sport's rules below.
- For a single match card, put the sides in one matches entry and leave home_team/away_team empty unless clubs are named.
- Set event_type: "team" when two teams/clubs meet and the card has (or implies) an overall team result; "tournament" for tournament, event, ladder, box-league or group results where many different players or pairs play and there is no home team versus away team; "single" for one match. For tournament cards leave home_team/away_team empty and home_score/away_score null, and put the round or group in each match's label when written.
- If the card has an overall team result, fill home_score/away_score; otherwise derive it from the matches won (leave null for a single match).
- title is a short headline for the result; build it from team or player names if no title is written.
- Keep names in the spelling on the card, tidied to normal capitalisation.

Identifying the sport (set sport and sport_confidence):
- Table tennis: games to 11 (win by 2; very old cards 21), best of 5 or 7 games, often team league sheets with letters like "A v X" and a doubles rubber.
- Pickleball: games to 11 (sometimes 15 or 21), win by 2, usually best of 3 and usually doubles; may show three-number calls like "4-2-1", side-out or rally scoring, DUPR or skill ratings. Mentions of "kitchen", "dink" or pickleball clubs settle it.
- Padel: scored in sets of games like 6-4, 7-5 or 7-6 with tiebreak points in brackets; always doubles; a deciding match tiebreak may be written like 10-8. Mentions of padel/pádel or club courts settle it.
- Use any printed headings, logos or league names first. If the scores alone could fit table tennis or pickleball, pick the more likely one and set sport_confidence to "low".

Per-sport scoring:
- Table tennis and pickleball: each entry in games is one game, with points in home/away and tiebreak null.
- Padel: each entry in games is one SET, with games won in home/away (e.g. 6 and 4). For a 7-6 set put the losing side's tiebreak points in tiebreak. A deciding match tiebreak counts as a set entry with its points (e.g. 10 and 8).
- If the user tells you the sport, trust it unless the card clearly says otherwise.`;

export class ExtractError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

let client;
function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

/**
 * Reads a scorecard photo. `meta`, if given, is filled with the model and token usage
 * (also when the read is rejected), for the ai_calls log. It never holds card content.
 */
export async function extractScorecard({ image, images, media_type, sport }, meta = {}) {
  // `images` holds the pages of one scorecard (from a multi-page PDF); `image` is a single photo.
  const pages = Array.isArray(images) ? images : [image];
  if (!pages.length || pages.some((p) => typeof p !== "string" || !p)) throw new ExtractError("Missing image data.");
  if (pages.length > MAX_PAGES) throw new ExtractError(`Too many pages. Pick up to ${MAX_PAGES} pages for one scorecard.`);
  if (!ALLOWED_TYPES.has(media_type)) throw new ExtractError("Unsupported image type. Use JPEG, PNG, WebP or GIF.");
  const blocks = pages.map((p) => {
    const data = p.replace(/^data:[^;]+;base64,/, "");
    if (data.length > MAX_BASE64_BYTES) throw new ExtractError("Image is too large (max ~5 MB).", 413);
    return { type: "image", source: { type: "base64", media_type, data } };
  });
  meta.pages = blocks.length;
  const intro = blocks.length > 1
    ? `These ${blocks.length} images are the pages, in order, of ONE scorecard. Combine them into a single result. `
    : "";

  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    ...(FALLBACKS ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
    ...(FAST ? { speed: "fast" } : {}),
    output_config: {
      effort: EFFORT,
      format: { type: "json_schema", schema: scorecardSchema },
    },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          ...blocks,
          {
            type: "text",
            text: intro + (SPORT_IDS.includes(sport)
              ? `The user says this is a ${sport.replace("_", " ")} scorecard. Transcribe it.`
              : "Transcribe this scorecard and identify the sport."),
          },
        ],
      },
    ],
  });

  meta.model = response.model || MODEL;
  meta.input_tokens = response.usage?.input_tokens ?? null;
  meta.output_tokens = response.usage?.output_tokens ?? null;

  if (response.stop_reason === "refusal") {
    throw new ExtractError("The image could not be processed. Try a different photo.", 422);
  }
  if (response.stop_reason === "max_tokens") {
    throw new ExtractError("The scorecard was too long to read in one go.", 422);
  }

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ExtractError("The AI returned an unreadable result. Please try again.", 502);
  }
  if (!parsed.is_scorecard) {
    throw new ExtractError("That doesn't look like a scorecard. Try a clearer photo of the sheet.", 422);
  }
  if (parsed.sport === "other") {
    throw new ExtractError("This looks like a different sport. SnapScoreCard supports table tennis, padel and pickleball for now.", 422);
  }
  return parsed;
}

// Maps SDK errors to HTTP responses for both the local server and serverless handler.
export function toHttpError(err) {
  if (err instanceof ExtractError) return { status: err.status, message: err.message };
  if (err instanceof Anthropic.APIError) {
    // Server-side log only: status, request id and the API's message help diagnose failures.
    console.error(`Claude API error ${err.status ?? ""} ${err.requestID ?? ""}: ${err.message}`);
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return { status: 500, message: "Server is missing a valid ANTHROPIC_API_KEY." };
  }
  if (err instanceof Anthropic.RateLimitError) {
    return { status: 429, message: "Too many requests right now. Please retry in a moment." };
  }
  if (err instanceof Anthropic.BadRequestError) {
    return { status: 400, message: "The image was rejected by the AI service. Try a clearer photo." };
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { status: 503, message: "Could not reach the AI service." };
  }
  if (err instanceof Anthropic.APIError) {
    return { status: 502, message: "The AI service had a problem. Please retry." };
  }
  if (/authentication method/i.test(err?.message || "")) {
    return { status: 500, message: "Server has no ANTHROPIC_API_KEY configured. Try the sample card meanwhile." };
  }
  console.error(err);
  return { status: 500, message: "Unexpected server error." };
}
