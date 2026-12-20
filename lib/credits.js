// Scan allowance and credits, stored in Directus.
// - Every browser gets FREE_SCANS free reads (per signed device id), with a per-IP backstop.
// - Signed-in users then spend credits: SIGNUP_BONUS on first sign-in, more from scan packs.
// The ledger is the source of truth (balance = SUM(delta)); users.credits caches it.
// Each grant/charge has a unique `ref`, so retries (webhooks, double clicks) never apply twice.
import { db, isUniqueViolation } from "./directus.js";
import { deviceHash, ipHash, verifyClerkToken } from "./identity.js";

export const FREE_SCANS = 3;
export const SIGNUP_BONUS = 1;
const FREE_PER_IP_PER_DAY = 6; // stops clearing site data from giving endless free scans

export const billingEnabled = () =>
  Boolean(process.env.DIRECTUS_URL && process.env.DIRECTUS_SERVICE_TOKEN && process.env.DEVICE_SECRET && process.env.CLERK_PUBLISHABLE_KEY);

export class PaymentRequired extends Error {
  constructor(code, message) {
    super(message);
    this.status = 402;
    this.code = code;
  }
}

/* ---------------- identity → records ---------------- */

const UTM_RE = /^[\w.\-+]{1,64}$/;
/** First-touch campaign label from the browser (e.g. "instagram"); anything else is dropped. */
export function cleanUtm(v) {
  const s = String(v || "").trim().toLowerCase();
  return UTM_RE.test(s) ? s : null;
}

/** Day bucket for reports, in UK time. */
export function dayKey(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(d);
}

export async function identify(headers, ip) {
  const auth = /^Bearer\s+(.+)$/i.exec(headers.authorization || "")?.[1];
  const host = (headers["x-forwarded-host"] || headers.host || "").split(",")[0].trim();
  const claims = auth ? await verifyClerkToken(auth.trim(), host) : null;
  const utmSource = cleanUtm(headers["x-utm-source"]);
  if (claims) claims.utmSource = utmSource; // only used when the account row is first created
  return {
    utmSource,
    claims,                              // null when not signed in (or token invalid/expired)
    tokenRejected: Boolean(auth && !claims),
    deviceHash: deviceHash(headers["x-device"]),
    ipHash: ipHash(ip),
  };
}

export async function getDevice(hash, ipH) {
  let dev = await db.first("devices", { device_hash: { _eq: hash } });
  if (!dev) {
    try {
      dev = await db.create("devices", { device_hash: hash, free_scans_used: 0, last_ip_hash: ipH, last_seen: new Date().toISOString() });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      dev = await db.first("devices", { device_hash: { _eq: hash } });
    }
  }
  return dev;
}

/** Finds or creates the account for a verified Clerk user and grants the one-off sign-up bonus. */
export async function getUser(claims) {
  let user = await db.first("users", { clerk_user_id: { _eq: claims.userId } });
  if (!user) {
    try {
      user = await db.create("users", { clerk_user_id: claims.userId, email: claims.email || null, credits: 0, utm_source: claims.utmSource || null });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      user = await db.first("users", { clerk_user_id: { _eq: claims.userId } });
    }
  }
  if (!user.signup_bonus_given) {
    const r = await addCredits(user, SIGNUP_BONUS, "signup_bonus", `signup:${claims.userId}`, "Welcome credit");
    user = await db.update("users", user.id, { signup_bonus_given: true, ...(r.balance !== undefined ? { credits: r.balance } : {}) });
  }
  if (claims.email && claims.email !== user.email) user = await db.update("users", user.id, { email: claims.email });
  return user;
}

/* ---------------- ledger ---------------- */

/**
 * Appends a ledger row and refreshes the cached balance.
 * Returns { balance } or { duplicate: true } when `ref` was already applied.
 */
export async function addCredits(user, delta, reason, ref, note) {
  let row;
  try {
    row = await db.create("ledger", { user: user.id, delta, reason, ref, note: note || null });
  } catch (err) {
    if (isUniqueViolation(err)) return { duplicate: true };
    throw err;
  }
  const balance = await db.sum("ledger", "delta", { user: { _eq: user.id } });
  await Promise.all([
    db.update("users", user.id, { credits: balance }),
    db.update("ledger", row.id, { balance_after: balance }),
  ]);
  return { balance };
}

/* ---------------- scans ---------------- */

/**
 * Takes payment for one scorecard read before calling the AI.
 * Free device scans are used first, then credits. Throws PaymentRequired when neither is left.
 * Returns a ticket for finishScan / refundScan.
 */
export async function reserveScan(who, { sportHint } = {}) {
  const device = await getDevice(who.deviceHash, who.ipHash);
  const user = who.claims ? await getUser(who.claims) : null;
  if (user?.status === "blocked") throw new PaymentRequired("blocked", "This account can't scan right now. Use Send feedback to contact us.");

  if ((device.free_scans_used || 0) < FREE_SCANS) {
    const recentFree = await db.count("ai_calls", {
      _and: [{ guest_ip: { _eq: who.ipHash } }, { charged: { _eq: "free" } }, { date_created: { _gte: "$NOW(-24 hours)" } }],
    });
    if (recentFree < FREE_PER_IP_PER_DAY) {
      await db.update("devices", device.id, { free_scans_used: (device.free_scans_used || 0) + 1, last_ip_hash: who.ipHash, last_seen: new Date().toISOString() });
      const call = await db.create("ai_calls", { user: user?.id || null, guest_device: who.deviceHash, guest_ip: who.ipHash, status: "pending", charged: "free", sport_hint: sportHint || null, day: dayKey() });
      return { kind: "free", call, device, user };
    }
  }

  if (!user) {
    throw new PaymentRequired("sign_in", `You've used your ${FREE_SCANS} free scans on this device. Sign in to get ${SIGNUP_BONUS} more free scan and buy scan packs.`);
  }
  if ((user.credits || 0) < 1) throw new PaymentRequired("no_credits", "You're out of scans. Buy a scan pack to keep reading scorecards.");

  const call = await db.create("ai_calls", { user: user.id, guest_device: who.deviceHash, guest_ip: who.ipHash, status: "pending", charged: "credit", sport_hint: sportHint || null, day: dayKey() });
  const r = await addCredits(user, -1, "scan", `scan:${call.id}`);
  if (r.balance < 0) {
    // Two scans raced for the last credit: give this one back.
    await addCredits(user, 1, "scan_refund", `scan_refund:${call.id}`, "Balance went below zero");
    await db.update("ai_calls", call.id, { status: "failed", charged: "none", error: "no credits" });
    throw new PaymentRequired("no_credits", "You're out of scans. Buy a scan pack to keep reading scorecards.");
  }
  return { kind: "credit", call, device, user };
}

const usage = (meta = {}) => ({
  model: meta.model || null,
  input_tokens: meta.input_tokens ?? null,
  pages: meta.pages ?? null,
  output_tokens: meta.output_tokens ?? null,
});

export async function finishScan(ticket, { sport, matches, ms, meta }) {
  await db.update("ai_calls", ticket.call.id, { status: "ok", sport: sport || null, matches: matches ?? null, duration_ms: ms, ...usage(meta) });
}

/** Gives the scan back when the read failed, so users never pay for an error. */
export async function refundScan(ticket, err, ms, meta) {
  const error = String(err?.message || err || "error").slice(0, 250);
  if (ticket.kind === "free") {
    const dev = await db.get("devices", ticket.device.id);
    await db.update("devices", dev.id, { free_scans_used: Math.max(0, (dev.free_scans_used || 0) - 1) });
  } else {
    await addCredits(ticket.user, 1, "scan_refund", `scan_refund:${ticket.call.id}`, "Scan failed");
  }
  // 422 = the AI looked and said "not a supported scorecard"; everything else is an error on our side.
  const status = err?.status === 422 ? "rejected" : "failed";
  await db.update("ai_calls", ticket.call.id, { status, charged: "none", error, duration_ms: ms, ...usage(meta) });
}

/* ---------------- account summary for the browser ---------------- */

export async function listPackages() {
  const rows = await db.list("packages", { filter: { active: { _eq: true } }, sort: "sort", fields: "code,name,scans,price_minor,currency,badge,stripe_price_id,stripe_test_price_id" });
  return rows || [];
}

export async function accountSummary(who, { device, user } = {}) {
  const dev = device || (who.deviceHash ? await getDevice(who.deviceHash, who.ipHash) : null);
  const u = user || (who.claims ? await getUser(who.claims) : null);
  return {
    free_total: FREE_SCANS,
    free_left: dev ? Math.max(0, FREE_SCANS - (dev.free_scans_used || 0)) : FREE_SCANS,
    signed_in: Boolean(u),
    email: u?.email || "",
    credits: u ? u.credits || 0 : 0,
  };
}
