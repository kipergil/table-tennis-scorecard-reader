// Stripe Checkout for scan packs, using the REST API directly (no SDK).
// STRIPE_SECRET_KEY decides the mode: sk_test_/rk_test_ keys use the packages' test prices.
import { createHmac, timingSafeEqual } from "node:crypto";
import { db, isUniqueViolation } from "./directus.js";
import { addCredits } from "./credits.js";

export const stripeEnabled = () => Boolean(process.env.STRIPE_SECRET_KEY);
export const stripeLive = () => !/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY || "");

export class CheckoutError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Flattens { a: { b: 1 }, c: [{ d: 2 }] } into Stripe's form encoding: a[b]=1&c[0][d]=2
function form(obj, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(method, path, params) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      ...(params ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body: params ? form(params) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Stripe ${method} ${path} failed: ${res.status} ${out.error?.type || ""} ${out.error?.message || ""}`);
    throw new CheckoutError(502, "The payment service had a problem. Please try again.");
  }
  return out;
}

export async function createCheckout(user, pkg, origin) {
  if (!stripeEnabled()) throw new CheckoutError(503, "Payments aren't switched on yet. Please check back soon.");
  const live = stripeLive();
  const price = live ? pkg.stripe_price_id : pkg.stripe_test_price_id;
  // Without a Stripe Price for this mode, charge the pack's price from Directus directly.
  const item = price
    ? { price, quantity: 1 }
    : {
        quantity: 1,
        price_data: {
          currency: pkg.currency || "gbp",
          unit_amount: pkg.price_minor,
          product_data: { name: `SnapScoreCard ${pkg.name} – ${pkg.scans} scans`, description: "Scorecard scans for SnapScoreCard. Scans never expire." },
        },
      };
  const meta = { app: "snapscorecard", user_id: user.id, package: pkg.code, scans: pkg.scans };
  const session = await stripe("POST", "/checkout/sessions", {
    mode: "payment",
    line_items: [item],
    success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?checkout=cancel`,
    client_reference_id: user.id,
    customer_email: user.email || undefined,
    metadata: meta,
    payment_intent_data: { metadata: meta, description: `SnapScoreCard ${pkg.name} – ${pkg.scans} scans` },
  });
  await db.create("orders", {
    user: user.id,
    package: pkg.id,
    stripe_session_id: session.id,
    scans: pkg.scans,
    amount_minor: session.amount_total ?? pkg.price_minor,
    currency: session.currency || pkg.currency,
    status: "pending",
    livemode: Boolean(session.livemode),
  });
  return session.url;
}

/* ---------------- fulfilment (webhook and return page) ---------------- */

async function orderFor(session) {
  let order = await db.first("orders", { stripe_session_id: { _eq: session.id } });
  if (order) return order;
  // Checkout started but the order row was never written: rebuild it from the session metadata.
  const m = session.metadata || {};
  const pkg = m.package ? await db.first("packages", { code: { _eq: m.package } }) : null;
  try {
    order = await db.create("orders", {
      user: m.user_id || null, package: pkg?.id || null, stripe_session_id: session.id,
      scans: Number(m.scans) || pkg?.scans || 0, amount_minor: session.amount_total || 0,
      currency: session.currency || "gbp", status: "pending", livemode: Boolean(session.livemode),
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    order = await db.first("orders", { stripe_session_id: { _eq: session.id } });
  }
  return order;
}

/** Adds the scans for a paid session exactly once. Safe to call from the webhook and the return page. */
export async function fulfil(session, eventId) {
  if (session.metadata?.app !== "snapscorecard") return { ignored: true };
  const order = await orderFor(session);
  if (session.payment_status !== "paid") return { order, paid: false };
  if (order.status === "paid") return { order, paid: true };
  const userId = order.user || session.metadata.user_id;
  const user = userId ? await db.get("users", userId) : null;
  if (!user) throw new Error(`Paid session ${session.id} has no SnapScoreCard user`);
  await addCredits(user, order.scans, "purchase", `order:${session.id}`, `${session.metadata.package || "pack"} (${session.livemode ? "live" : "test"})`);
  const updated = await db.update("orders", order.id, {
    status: "paid",
    stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null,
    stripe_event_id: eventId || null,
  });
  return { order: updated, paid: true };
}

async function markOrder(session, status) {
  if (session.metadata?.app !== "snapscorecard") return;
  const order = await orderFor(session);
  if (order.status === "pending") await db.update("orders", order.id, { status });
}

/** Return page: looks the session up at Stripe so credits appear even if the webhook is slow. */
export async function checkoutStatus(user, sessionId) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId || "")) return null;
  const order = await db.first("orders", { stripe_session_id: { _eq: sessionId } });
  if (!order || order.user !== user.id) return null;
  if (order.status !== "pending" || !stripeEnabled()) return { status: order.status, scans: order.scans };
  const session = await stripe("GET", `/checkout/sessions/${sessionId}`);
  if (session.client_reference_id !== user.id) return null;
  if (session.payment_status === "paid") {
    const r = await fulfil(session);
    return { status: r.order.status, scans: r.order.scans };
  }
  if (session.status === "expired") { await markOrder(session, "expired"); return { status: "expired", scans: order.scans }; }
  return { status: "pending", scans: order.scans };
}

/**
 * Credits any of the user's recent pending orders that Stripe says are paid.
 * Covers a missed webhook or a buyer who closed the tab before returning to the app.
 */
export async function reconcileOrders(user) {
  if (!stripeEnabled()) return 0;
  const pending = await db.list("orders", {
    filter: { _and: [{ user: { _eq: user.id } }, { status: { _eq: "pending" } }, { livemode: { _eq: stripeLive() } }, { date_created: { _gte: "$NOW(-24 hours)" } }] },
    fields: "stripe_session_id",
    limit: 5,
  });
  let added = 0;
  for (const o of pending || []) {
    const session = await stripe("GET", `/checkout/sessions/${o.stripe_session_id}`).catch(() => null);
    if (!session || session.client_reference_id !== user.id) continue;
    if (session.payment_status === "paid") { const r = await fulfil(session); if (r.paid) added += r.order.scans; }
    else if (session.status === "expired") await markOrder(session, "expired");
  }
  return added;
}

/* ---------------- webhook ---------------- */

// STRIPE_WEBHOOK_SECRET may list several secrets separated by commas (e.g. the live and the
// test endpoint both pointing at production); a signature from any of them is accepted.
export function verifyWebhook(raw, sigHeader, secrets = process.env.STRIPE_WEBHOOK_SECRET) {
  const list = (secrets || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!list.length || !sigHeader) return null;
  const parts = {};
  const v1 = [];
  for (const item of sigHeader.split(",")) {
    const [k, v] = item.split("=");
    if (k === "t") parts.t = v;
    if (k === "v1") v1.push(v);
  }
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return null;
  const ok = list.some((secret) => {
    const expected = createHmac("sha256", secret).update(`${parts.t}.`).update(raw).digest("hex");
    return v1.some((s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
  });
  if (!ok) return null;
  return JSON.parse(raw.toString("utf8"));
}

export async function handleEvent(event) {
  const session = event.data?.object;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return fulfil(session, event.id);
    case "checkout.session.async_payment_failed":
      return markOrder(session, "failed");
    case "checkout.session.expired":
      return markOrder(session, "expired");
    default:
      return { ignored: true };
  }
}
