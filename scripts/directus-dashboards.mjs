// Builds the SnapScoreCard Insights dashboards in Directus. Safe to re-run: each dashboard is
// found by name and its panels are replaced.
//
//   DIRECTUS_URL=https://your-directus DIRECTUS_TOKEN=<admin token> node scripts/directus-dashboards.mjs
//
// Also exports buildDashboards() and the panel helpers so other apps can reuse them.

const URL_ = (process.env.DIRECTUS_URL || "").replace(/\/$/, "");
const TOKEN = process.env.DIRECTUS_TOKEN || "";

async function api(method, path, body) {
  const res = await fetch(URL_ + path, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(out.errors?.[0]?.message || out)}`);
  return out.data;
}

/* ---------------- panel helpers ---------------- */

export const last = (days, field = "date_created") => ({ [field]: { _gte: `$NOW(-${days} days)` } });
export const and = (...f) => ({ _and: f.filter(Boolean) });

export const label = (text, w = 48) => ({ w, h: 3, type: "label", show_header: false, options: { text, fontSize: "large", fontWeight: 700, color: "#94A3B8" } });

export const metric = (name, collection, { fn = "count", field = "id", filter, suffix, prefix, decimals = 0, icon, color, note, w = 8 } = {}) => ({
  w, h: 6, type: "metric", name, icon, color, note,
  options: { collection, field, function: fn, filter, suffix, prefix, decimals, abbreviate: true, sortField: "date_created" },
});

export const series = (name, collection, { fn = "count", valueField = "id", dateField = "date_created", filter, days = 30, precision = "day", color, w = 24, h = 14, icon } = {}) => ({
  w, h, type: "time-series", name, icon,
  options: {
    collection, function: fn, valueField, dateField, precision, range: `${days} days`, color, filter,
    curveType: "smooth", fillType: "gradient", decimals: 0, showXAxis: true, showYAxis: true, missingData: 0,
  },
});

export const pie = (name, collection, column, { filter, w = 16, h = 14, icon, note, donut = true } = {}) => ({
  w, h, type: "pie-chart", name, icon, note,
  options: { collection, column, function: "count", filter, donut, showLabels: true, legend: "bottom", decimals: 0 },
});

export const bar = (name, collection, xAxis, { fn = "count", yAxis = "id", filter, w = 24, h = 14, icon, note, horizontal = true, color } = {}) => ({
  w, h, type: "bar-chart", name, icon, note,
  options: { collection, xAxis, yAxis, function: fn, filter, horizontal, color, decimals: 0, showDataLabel: true },
});

export const list = (name, collection, template, { filter, limit = 10, w = 24, h = 12, icon, sortField = "date_created" } = {}) => ({
  w, h, type: "list", name, icon,
  options: { collection, displayTemplate: template, filter, limit, sortField, sortDirection: "desc", linkToItem: true },
});

/** Flows panels left to right in rows `width` units wide. */
function layout(panels, width = 48) {
  let x = 1, y = 1, rowH = 0;
  return panels.map((p) => {
    if (x + p.w - 1 > width) { x = 1; y += rowH; rowH = 0; }
    const out = { ...p, position_x: x, position_y: y, width: p.w, height: p.h };
    x += p.w; rowH = Math.max(rowH, p.h);
    delete out.w; delete out.h;
    return out;
  });
}

export async function buildDashboards(dashboards) {
  if (!URL_ || !TOKEN) throw new Error("Set DIRECTUS_URL and DIRECTUS_TOKEN (an admin token).");
  for (const d of dashboards) {
    let dash = (await api("GET", `/dashboards?filter[name][_eq]=${encodeURIComponent(d.name)}&limit=1`))?.[0];
    if (dash) {
      await api("PATCH", `/dashboards/${dash.id}`, { icon: d.icon, color: d.color, note: d.note });
      const old = await api("GET", `/panels?filter[dashboard][_eq]=${dash.id}&fields=id&limit=-1`);
      if (old.length) await api("DELETE", "/panels", old.map((p) => p.id));
    } else {
      dash = await api("POST", "/dashboards", { name: d.name, icon: d.icon, color: d.color, note: d.note });
    }
    const panels = layout(d.panels).map((p) => ({ show_header: true, ...p, dashboard: dash.id }));
    await api("POST", "/panels", panels);
    console.log(`✓ ${d.name}: ${panels.length} panels (${URL_}/admin/insights/${dash.id})`);
  }
}

/* ---------------- SnapScoreCard ---------------- */

const C = (n) => `snapscorecard_${n}`;
const d30 = last(30);
const paidLive = and({ status: { _eq: "paid" } }, { livemode: { _eq: true } });

export const SNAPSCORECARD = [
  {
    name: "SnapScoreCard · AI reads",
    icon: "document_scanner",
    color: "#F97316",
    note: "Scorecard reads, outcomes, sports and AI cost. Tiles and charts cover the last 30 days unless stated.",
    panels: [
      metric("Reads", C("ai_calls"), { filter: d30, icon: "document_scanner" }),
      metric("Successful", C("ai_calls"), { filter: and(d30, { status: { _eq: "ok" } }), color: "#22C55E", icon: "check_circle" }),
      metric("Rejected", C("ai_calls"), { filter: and(d30, { status: { _eq: "rejected" } }), color: "#F59E0B", icon: "block", note: "Not a supported scorecard (refunded)." }),
      metric("Failed", C("ai_calls"), { filter: and(d30, { status: { _eq: "failed" } }), color: "#EF4444", icon: "error", note: "Errors on our side (refunded)." }),
      metric("Avg read (ms)", C("ai_calls"), { fn: "avg", field: "duration_ms", filter: and(d30, { status: { _eq: "ok" } }), icon: "timer" }),
      metric("Matches per card", C("ai_calls"), { fn: "avg", field: "matches", filter: and(d30, { status: { _eq: "ok" } }), decimals: 1, icon: "format_list_numbered" }),

      series("Reads per day", C("ai_calls"), { color: "#F97316", w: 32, icon: "show_chart" }),
      pie("Outcome · 30d", C("ai_calls"), "status", { filter: d30 }),

      pie("Detected sport · 30d", C("ai_calls"), "sport", { filter: and(d30, { status: { _eq: "ok" } }) }),
      pie("Sport picked by user · 30d", C("ai_calls"), "sport_hint", { filter: d30, note: "Empty = Auto-detect" }),
      pie("Paid with · 30d", C("ai_calls"), "charged", { filter: d30 }),

      metric("Input tokens", C("ai_calls"), { fn: "sum", field: "input_tokens", filter: d30, icon: "input", w: 12 }),
      metric("Output tokens", C("ai_calls"), { fn: "sum", field: "output_tokens", filter: d30, icon: "output", w: 12 }),
      metric("Avg tokens in / read", C("ai_calls"), { fn: "avg", field: "input_tokens", filter: and(d30, { status: { _eq: "ok" } }), icon: "token", w: 12 }),
      metric("Avg tokens out / read", C("ai_calls"), { fn: "avg", field: "output_tokens", filter: and(d30, { status: { _eq: "ok" } }), icon: "token", w: 12 }),

      series("Input tokens per day", C("ai_calls"), { fn: "sum", valueField: "input_tokens", color: "#6366F1", icon: "token" }),
      bar("Model · 30d", C("ai_calls"), "model", { filter: d30, icon: "smart_toy" }),

      list("Latest problems", C("ai_calls"), "{{status}} · {{sport_hint}} · {{error}}", { filter: { status: { _in: ["failed", "rejected"] } }, w: 48, icon: "bug_report" }),
    ],
  },
  {
    name: "SnapScoreCard · Growth & revenue",
    icon: "payments",
    color: "#22C55E",
    note: "Accounts, scan-pack sales and the paywall funnel. Tiles and charts cover the last 30 days unless stated. Amounts are in pence, live payments only.",
    panels: [
      metric("Accounts (all time)", C("users"), { icon: "group" }),
      metric("New accounts", C("users"), { filter: d30, icon: "person_add", color: "#22C55E" }),
      metric("Devices seen", C("devices"), { filter: last(30, "last_seen"), icon: "devices" }),
      metric("Paid orders", C("orders"), { filter: and(d30, paidLive), icon: "shopping_cart", color: "#22C55E" }),
      metric("Revenue · 30d (pence)", C("orders"), { fn: "sum", field: "amount_minor", filter: and(d30, paidLive), icon: "payments", color: "#22C55E" }),
      metric("Revenue · all time (pence)", C("orders"), { fn: "sum", field: "amount_minor", filter: paidLive, icon: "savings" }),

      series("Sales per day (pence)", C("orders"), { fn: "sum", valueField: "amount_minor", filter: paidLive, days: 90, color: "#22C55E", w: 32, icon: "payments" }),
      pie("Orders by status · 30d", C("orders"), "status", { filter: d30 }),

      series("New accounts per day", C("users"), { days: 90, color: "#0EA5E9", icon: "person_add" }),
      bar("Scans sold by pack · all time", C("orders"), "scans", { filter: paidLive, icon: "inventory_2", note: "Pack size → number of paid orders" }),

      metric("Paywall shown", C("events"), { filter: and(d30, { type: { _eq: "paywall_view" } }), icon: "lock", w: 8 }),
      metric("Paywall closed", C("events"), { filter: and(d30, { type: { _eq: "paywall_dismiss" } }), icon: "close", w: 8 }),
      metric("Sign-up opened", C("events"), { filter: and(d30, { type: { _in: ["signup_prompt", "signin_prompt"] } }), icon: "login", w: 8 }),
      metric("Checkout started", C("events"), { filter: and(d30, { type: { _eq: "checkout_start" } }), icon: "shopping_cart_checkout", w: 8 }),
      metric("Checkout cancelled", C("events"), { filter: and(d30, { type: { _eq: "checkout_cancel" } }), icon: "remove_shopping_cart", w: 8 }),
      metric("Credits in wallets", C("users"), { fn: "sum", field: "credits", icon: "account_balance_wallet", w: 8 }),

      bar("Events · 30d", C("events"), "type", { filter: d30, icon: "insights" }),
      series("Events per day", C("events"), { color: "#A855F7", icon: "insights" }),

      bar("Export formats · 30d", C("events"), "detail", { filter: and(d30, { type: { _eq: "export" } }), w: 12, icon: "download" }),
      bar("Invite channel · 30d", C("events"), "detail", { filter: and(d30, { type: { _eq: "invite_share" } }), w: 12, icon: "share" }),
      pie("Sign-ups by campaign", C("users"), "utm_source", { w: 12 }),
      pie("Events by campaign · 30d", C("events"), "utm_source", { filter: d30, w: 12 }),

      list("Latest orders", C("orders"), "{{status}} · {{scans}} scans · {{amount_minor}}p · live={{livemode}}", { w: 48, h: 10, icon: "receipt_long" }),
    ],
  },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  buildDashboards(SNAPSCORECARD).catch((e) => { console.error(e.message); process.exit(1); });
}
