// First-party product events (paywall views, checkouts started, exports, shares...), modelled on SnapSteal.
// Only fixed labels are stored: never photos, player or team names, scores or free text.
import { db } from "./directus.js";
import { SPORT_IDS } from "../public/js/sports.js";

// Keep in step with EVENT_TYPES in scripts/directus-setup.mjs.
export const EVENT_TYPES = new Set([
  "paywall_view", "paywall_dismiss", "limit_hit", "signin_prompt", "signup_prompt", "buy_view", "checkout_start", "checkout_cancel",
  "sample_open", "check_done", "export", "social_download", "social_share", "link_create", "link_update", "link_delete",
  "invite_share", "card_discard", "pdf_import",
]);
const DETAIL_RE = /^[a-z0-9_.\-+]{1,32}$/;
const MAX_BATCH = 20;

/** Validates a batch from the browser; drops anything that isn't a known label. */
export function cleanEvents(body) {
  const list = Array.isArray(body?.events) ? body.events : body ? [body] : [];
  return list
    .slice(0, MAX_BATCH)
    .filter((e) => e && EVENT_TYPES.has(e.type))
    .map((e) => ({
      type: e.type,
      sport: SPORT_IDS.includes(e.sport) ? e.sport : null,
      detail: typeof e.detail === "string" && DETAIL_RE.test(e.detail) ? e.detail : null,
    }));
}

/** Stores events for a signed-in user (by account) or a guest (by hashed device id). */
export async function recordEvents(events, { user, deviceHash, utmSource }) {
  if (!events.length) return 0;
  const rows = events.map((e) => ({
    ...e,
    user: user?.id || null,
    guest_device: user ? null : deviceHash || null,
    utm_source: utmSource || null,
  }));
  await db.createMany("events", rows);
  return rows.length;
}
