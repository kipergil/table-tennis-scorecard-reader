// Reads a photo of a table tennis scorecard with Claude vision and returns
// structured JSON that the frontend can edit, export and turn into a social card.
import Anthropic from "@anthropic-ai/sdk";

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_BASE64_BYTES = 7_000_000; // ~5 MB decoded, the API's per-image limit

// Structured outputs allow at most 16 nullable/union-typed fields per schema, so text
// fields use "" for blank and only numbers are nullable.
const gameSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    home: { type: ["integer", "null"], description: "Points scored by the home/left player in this game" },
    away: { type: ["integer", "null"], description: "Points scored by the away/right player in this game" },
  },
  required: ["home", "away"],
};

const matchSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    label: { type: "string", description: "Set/rubber label as printed, e.g. 'A v X', 'Doubles', 'Match 3'" },
    home_player: { type: "string" },
    away_player: { type: "string" },
    games: { type: "array", items: gameSchema },
    home_games_won: { type: ["integer", "null"] },
    away_games_won: { type: ["integer", "null"] },
    winner: { type: "string", enum: ["home", "away", "none"], description: "'none' if undecided or unreadable" },
  },
  required: ["label", "home_player", "away_player", "games", "home_games_won", "away_games_won", "winner"],
};

export const scorecardSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    is_scorecard: { type: "boolean", description: "False if the image is not a table tennis scorecard" },
    title: { type: "string", description: "Short headline, e.g. 'Riverside A vs Hilltop B'" },
    competition: { type: "string", description: "League, division, tournament or cup name" },
    date: { type: "string", description: "Date as written, ISO 8601 if unambiguous" },
    venue: { type: "string" },
    format: { type: "string", enum: ["singles", "doubles", "team", "unknown"] },
    home_team: { type: "string" },
    away_team: { type: "string" },
    home_score: { type: ["integer", "null"], description: "Overall match score for home (sets/rubbers won)" },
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
    "is_scorecard", "title", "competition", "date", "venue", "format", "home_team", "away_team",
    "home_score", "away_score", "matches", "notes", "uncertain_fields",
  ],
};

const SYSTEM = `You transcribe photos of table tennis scorecards (league team sheets, tournament match cards, umpire sheets, handwritten or printed) into structured data.

Rules:
- Transcribe exactly what is written. Never invent players, scores or dates. Use an empty string for blank or illegible text and null for blank or illegible numbers, and list anything illegible in uncertain_fields.
- "home" is the left/first-listed side, "away" the right/second-listed side.
- Each individual match (rubber/set between players or pairs) is one entry in matches, with every game's points in order.
- If games-won or winner are not written but the game points are clear, derive them (a game is won at 11+ with a 2-point lead, or 21 on older cards).
- For a single match card, put the two players in one matches entry and leave home_team/away_team null unless clubs are named.
- If the card has an overall team result, fill home_score/away_score; otherwise derive it from the matches won.
- title is a short headline for the result; build it from team or player names if no title is written.
- Keep names in the spelling on the card, tidied to normal capitalisation.`;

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

export async function extractScorecard({ image, media_type }) {
  if (typeof image !== "string" || !image) throw new ExtractError("Missing image data.");
  if (!ALLOWED_TYPES.has(media_type)) throw new ExtractError("Unsupported image type. Use JPEG, PNG, WebP or GIF.");
  const data = image.replace(/^data:[^;]+;base64,/, "");
  if (data.length > MAX_BASE64_BYTES) throw new ExtractError("Image is too large (max ~5 MB).", 413);

  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: {
      effort: "medium",
      format: { type: "json_schema", schema: scorecardSchema },
    },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type, data } },
          { type: "text", text: "Transcribe this scorecard." },
        ],
      },
    ],
  });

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
    throw new ExtractError("That doesn't look like a table tennis scorecard.", 422);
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
