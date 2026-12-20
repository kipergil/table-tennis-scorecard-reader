#!/usr/bin/env node
// Creates SnapScoreCard's Directus folder, collections, relations, service role/policy and service account.
// Safe to run again: it only adds what is missing (it never changes or deletes existing fields or data).
//
//   DIRECTUS_URL=https://your-directus DIRECTUS_TOKEN=<admin token> node scripts/directus-setup.mjs
//
// Options:
//   --service-token-file <path>   when the service account is created (or has no token yet), write its new
//                                 static token to this file (mode 600) instead of printing it.
//
// Mirrors the conventions of the other apps on this instance (e.g. SnapSteal): one folder, collections
// prefixed with the app name, and a "<App> Service" role + policy with CRUD on those collections only and
// no Data Studio access. The public role gets nothing.

import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const URL_ = (process.env.DIRECTUS_URL || "").replace(/\/$/, "");
const TOKEN = process.env.DIRECTUS_TOKEN || "";
if (!URL_ || !TOKEN) {
  console.error("Set DIRECTUS_URL and DIRECTUS_TOKEN (an admin token).");
  process.exit(1);
}
const argv = process.argv.slice(2);
const tokenFile = argv.includes("--service-token-file") ? argv[argv.indexOf("--service-token-file") + 1] : "";

const APP = "SnapScoreCard";
const FOLDER = "snapscorecard";
const P = "snapscorecard_";

async function api(method, path, body) {
  const res = await fetch(URL_ + path, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) {
    const msg = data?.errors?.map((e) => e.message).join("; ") || text.slice(0, 300);
    throw new Error(`${method} ${path} → ${res.status}: ${msg}`);
  }
  return data?.data;
}
const log = (...a) => console.log(...a);

// ---------- field helpers ----------
const uuidPk = () => ({
  field: "id", type: "uuid",
  meta: { special: ["uuid"], interface: "input", readonly: true, hidden: true },
  schema: { is_primary_key: true, length: 36, has_auto_increment: false },
});
const dateCreated = () => ({ field: "date_created", type: "timestamp", meta: { special: ["date-created"], interface: "datetime", readonly: true, hidden: true, width: "half" }, schema: {} });
const dateUpdated = () => ({ field: "date_updated", type: "timestamp", meta: { special: ["date-updated"], interface: "datetime", readonly: true, hidden: true, width: "half" }, schema: {} });
const str = (field, { note, unique, required, def, len = 255, width = "half" } = {}) => ({
  field, type: "string",
  meta: { interface: "input", note: note || null, required: !!required, width },
  schema: { max_length: len, is_unique: !!unique, is_nullable: !required, default_value: def ?? null },
});
const text = (field, note) => ({ field, type: "text", meta: { interface: "input-multiline", note: note || null, width: "full" }, schema: {} });
const int = (field, { note, def = null, required } = {}) => ({
  field, type: "integer",
  meta: { interface: "input", note: note || null, required: !!required, width: "half" },
  schema: { default_value: def, is_nullable: !required },
});
const bool = (field, def, note) => ({ field, type: "boolean", meta: { special: ["cast-boolean"], interface: "boolean", note: note || null, width: "half" }, schema: { default_value: def, is_nullable: false } });
const ts = (field, note) => ({ field, type: "timestamp", meta: { interface: "datetime", note: note || null, width: "half" }, schema: {} });
const select = (field, choices, { def, note, required = true } = {}) => ({
  field, type: "string",
  meta: { interface: "select-dropdown", options: { choices: choices.map((c) => ({ text: c, value: c })) }, display: "labels", note: note || null, width: "half", required },
  schema: { max_length: 32, default_value: def ?? null, is_nullable: !required },
});
const m2o = (field, note) => ({ field, type: "uuid", meta: { special: ["m2o"], interface: "select-dropdown-m2o", note: note || null, width: "half" }, schema: {} });

// ---------- the data model ----------
// Keep in step with EVENT_TYPES in lib/events.js.
const EVENT_TYPES = [
  "paywall_view", "paywall_dismiss", "limit_hit", "signin_prompt", "signup_prompt", "buy_view", "checkout_start", "checkout_cancel",
  "sample_open", "check_done", "export", "social_download", "social_share", "link_create", "link_update", "link_delete",
  "invite_share", "card_discard", "pdf_import",
];

const COLLECTIONS = [
  {
    collection: `${P}users`, icon: "person", display: "{{email}} ({{credits}} credits)",
    note: "SnapScoreCard accounts, one per Clerk user. `credits` is a cache of the ledger total, kept in step by the API.",
    fields: [
      uuidPk(),
      str("clerk_user_id", { unique: true, required: true, note: "Clerk user id (external identity)." }),
      str("email"),
      int("credits", { def: 0, required: true, note: "Scan credits available. Cache of SUM(ledger.delta); the API keeps it in step." }),
      bool("signup_bonus_given", false, "The one-off sign-up credit has been granted."),
      select("status", ["active", "blocked"], { def: "active" }),
      str("stripe_customer_id", { unique: true, note: "Stripe Customer id, set at first checkout." }),
      str("utm_source", { len: 64, note: "First-touch utm_source of the browser that signed up." }),
      dateCreated(), dateUpdated(),
    ],
  },
  {
    collection: `${P}devices`, icon: "devices", display: "{{free_scans_used}} free scans · {{date_created}}",
    note: "Anonymous allowance: one row per signed device id (hashed). No personal data.",
    fields: [
      uuidPk(),
      str("device_hash", { unique: true, required: true, note: "SHA-256 of the signed device id." }),
      int("free_scans_used", { def: 0, required: true }),
      str("last_ip_hash", { note: "Hashed IP of the latest request." }),
      ts("last_seen"),
      dateCreated(),
    ],
  },
  {
    collection: `${P}packages`, icon: "sell", display: "{{name}} · {{scans}} scans", sort: "sort",
    note: "Scan packages on sale. Prices in minor units (pence). stripe_price_id is the live Stripe Price, stripe_test_price_id the test-mode one.",
    fields: [
      uuidPk(),
      str("code", { unique: true, required: true, len: 32, note: "Stable key used by the app, e.g. starter." }),
      str("name", { required: true }),
      int("scans", { required: true }),
      int("price_minor", { required: true, note: "Price in pence (or the currency's minor unit)." }),
      str("currency", { def: "gbp", required: true, len: 3 }),
      str("stripe_price_id", { unique: true, note: "Live-mode Stripe Price (price_…)." }),
      str("stripe_test_price_id", { unique: true, note: "Test-mode Stripe Price, used by preview deployments." }),
      str("badge", { note: "Optional label, e.g. Best value." }),
      bool("active", true),
      int("sort"),
    ],
  },
  {
    collection: `${P}ledger`, icon: "account_balance_wallet", display: "{{delta}} · {{reason}}",
    note: "Append-only credit history. Balance = SUM(delta) per user. `ref` makes grants idempotent.",
    fields: [
      uuidPk(),
      m2o("user"),
      int("delta", { required: true, note: "+ for grants and purchases, − for scans." }),
      select("reason", ["signup_bonus", "purchase", "scan", "scan_refund", "adjustment"]),
      str("ref", { unique: true, note: "Idempotency key: checkout session id, ai call id, …" }),
      int("balance_after"),
      str("note", { width: "full" }),
      dateCreated(),
    ],
  },
  {
    collection: `${P}orders`, icon: "receipt_long", display: "{{status}} · {{scans}} scans · {{amount_minor}}",
    note: "Stripe Checkout purchases. Created when checkout starts, marked paid by the webhook.",
    fields: [
      uuidPk(),
      m2o("user"),
      m2o("package"),
      str("stripe_session_id", { unique: true, required: true }),
      str("stripe_payment_intent"),
      str("stripe_event_id", { note: "The webhook event that completed it." }),
      int("scans", { required: true }),
      int("amount_minor", { required: true }),
      str("currency", { def: "gbp", required: true, len: 3 }),
      select("status", ["pending", "paid", "expired", "failed"], { def: "pending" }),
      bool("livemode", false, "True for real payments; false for Stripe test mode."),
      text("receipt_url"),
      dateCreated(), dateUpdated(),
    ],
  },
  {
    collection: `${P}ai_calls`, icon: "bolt", display: "{{status}} · {{charged}}",
    note: "One row per scorecard read: the usage log behind free scans and credits. No photos, names or scores.",
    fields: [
      uuidPk(),
      m2o("user"),
      str("guest_device", { note: "Hashed device id, guests only." }),
      str("guest_ip", { note: "Hashed IP, guests only." }),
      select("status", ["pending", "ok", "rejected", "failed"], { def: "pending", note: "rejected = the photo wasn't a supported scorecard; failed = an error." }),
      select("charged", ["free", "credit", "none"], { def: "none" }),
      str("sport_hint", { len: 32, note: "Sport picked before upload (auto = detect)." }),
      str("sport", { len: 32, note: "Sport the AI read." }),
      int("matches", { note: "Number of matches read (no names or scores are stored)." }),
      int("pages", { note: "Images sent in one read: 1 for a photo, more for a multi-page PDF read as one scorecard." }),
      str("model", { len: 64 }),
      int("input_tokens"),
      int("output_tokens"),
      int("duration_ms"),
      str("day", { len: 10, note: "Local date (Europe/London), YYYY-MM-DD." }),
      str("error", { len: 255 }),
      dateCreated(), dateUpdated(),
    ],
  },
  {
    collection: `${P}events`, icon: "insights", display: "{{type}} · {{detail}}",
    note: "Product events (paywall, checkout, exports, shares…). Only labels and ids: never photos, names or scores.",
    fields: [
      uuidPk(),
      select("type", EVENT_TYPES),
      m2o("user"),
      str("guest_device", { note: "Hashed device id, guests only." }),
      str("sport", { len: 32 }),
      str("detail", { len: 64, note: "Short label: export format, pack code, paywall reason…" }),
      str("utm_source", { len: 64, note: "First-touch utm_source." }),
      dateCreated(),
    ],
  },
];

const RELATIONS = [
  { collection: `${P}ledger`, field: "user", related: `${P}users`, one_field: "ledger", on_delete: "SET NULL" },
  { collection: `${P}orders`, field: "user", related: `${P}users`, one_field: "orders", on_delete: "SET NULL" },
  { collection: `${P}orders`, field: "package", related: `${P}packages`, one_field: null, on_delete: "SET NULL" },
  { collection: `${P}ai_calls`, field: "user", related: `${P}users`, one_field: "ai_calls", on_delete: "SET NULL" },
  { collection: `${P}events`, field: "user", related: `${P}users`, one_field: "events", on_delete: "SET NULL" },
];

// ---------- run ----------
const existing = new Set(((await api("GET", "/collections?limit=-1")) || []).map((c) => c.collection));

if (!existing.has(FOLDER)) {
  await api("POST", "/collections", {
    collection: FOLDER, schema: null,
    meta: { icon: "document_scanner", note: `${APP} — scan credits, accounts and payments`, collapse: "open" },
  });
  log(`+ folder ${FOLDER}`);
} else log(`= folder ${FOLDER}`);

let sort = 1;
for (const c of COLLECTIONS) {
  if (!existing.has(c.collection)) {
    await api("POST", "/collections", {
      collection: c.collection,
      meta: { icon: c.icon, note: c.note, group: FOLDER, display_template: c.display, sort_field: c.sort || null, accountability: "all", sort: sort },
      schema: {},
      fields: c.fields,
    });
    log(`+ collection ${c.collection}`);
  } else {
    const have = new Set(((await api("GET", `/fields/${c.collection}`)) || []).map((f) => f.field));
    for (const f of c.fields) {
      if (have.has(f.field)) continue;
      await api("POST", `/fields/${c.collection}`, f);
      log(`+ field ${c.collection}.${f.field}`);
    }
    log(`= collection ${c.collection}`);
  }
  sort++;
}

const relations = (await api("GET", "/relations?limit=-1")) || [];
for (const r of RELATIONS) {
  if (relations.some((x) => x.collection === r.collection && x.field === r.field)) { log(`= relation ${r.collection}.${r.field}`); continue; }
  await api("POST", "/relations", {
    collection: r.collection, field: r.field, related_collection: r.related,
    meta: { one_field: r.one_field, sort_field: null, one_deselect_action: "nullify" },
    schema: { on_delete: r.on_delete },
  });
  if (r.one_field) {
    const have = new Set(((await api("GET", `/fields/${r.related}`)) || []).map((f) => f.field));
    if (!have.has(r.one_field)) await api("POST", `/fields/${r.related}`, { field: r.one_field, type: "alias", meta: { special: ["o2m"], interface: "list-o2m", readonly: true } });
  }
  log(`+ relation ${r.collection}.${r.field} → ${r.related}`);
}

// ---------- service policy, role and account ----------
const POLICY = `${APP} Service`;
const desc = `${APP}'s API server token. Never exposed to the browser.`;
let policy = ((await api("GET", `/policies?filter[name][_eq]=${encodeURIComponent(POLICY)}&fields=id`)) || [])[0];
if (!policy) {
  policy = await api("POST", "/policies", { name: POLICY, icon: "smart_toy", description: desc, admin_access: false, app_access: false, enforce_tfa: false });
  log(`+ policy ${POLICY}`);
} else log(`= policy ${POLICY}`);

const perms = (await api("GET", `/permissions?filter[policy][_eq]=${policy.id}&limit=-1&fields=collection,action`)) || [];
for (const c of COLLECTIONS) {
  for (const action of ["create", "read", "update", "delete"]) {
    if (perms.some((p) => p.collection === c.collection && p.action === action)) continue;
    await api("POST", "/permissions", { policy: policy.id, collection: c.collection, action, fields: ["*"], permissions: {}, validation: {} });
    log(`+ permission ${c.collection} ${action}`);
  }
}

let role = ((await api("GET", `/roles?filter[name][_eq]=${encodeURIComponent(POLICY)}&fields=id`)) || [])[0];
if (!role) {
  role = await api("POST", "/roles", { name: POLICY, icon: "smart_toy", description: desc, policies: { create: [{ policy: policy.id }] } });
  log(`+ role ${POLICY}`);
} else log(`= role ${POLICY}`);

const EMAIL = "service@snapscorecard.app";
let user = ((await api("GET", `/users?filter[email][_eq]=${encodeURIComponent(EMAIL)}&fields=id,token`)) || [])[0];
let newToken = "";
if (!user) {
  newToken = randomBytes(24).toString("base64url");
  user = await api("POST", "/users", { first_name: APP, last_name: "Service Account", email: EMAIL, role: role.id, status: "active", token: newToken, description: desc });
  log(`+ user ${EMAIL}`);
} else if (!user.token) {
  newToken = randomBytes(24).toString("base64url");
  await api("PATCH", `/users/${user.id}`, { token: newToken });
  log(`= user ${EMAIL} (token added)`);
} else log(`= user ${EMAIL} (already has a token; left unchanged)`);

if (newToken) {
  if (tokenFile) {
    writeFileSync(tokenFile, newToken + "\n", { mode: 0o600 });
    log(`Service token written to ${tokenFile}`);
  } else {
    log(`\nService token (store it as DIRECTUS_SERVICE_TOKEN; it is not shown again):\n${newToken}\n`);
  }
}
log("\nDone. Remove the admin token from your Directus user when you no longer need it.");
