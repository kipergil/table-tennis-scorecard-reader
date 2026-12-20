// Creates (or recreates) two Directus Flows for managing scan credits by hand:
//
// 1. "SnapScoreCard — Grant scans": a button on a SnapScoreCard user's page in Directus.
//    It asks for a number of scans (negative to take scans away) and a note, then adds an
//    "adjustment" row to snapscorecard_ledger.
// 2. "SnapScoreCard — Sync credits after adjustment": whenever an "adjustment" ledger row
//    is created (by the button or by hand in the ledger), it recomputes the user's balance
//    from the ledger and updates snapscorecard_users.credits and the row's balance_after.
//
// Run with an admin token:  DIRECTUS_URL=… DIRECTUS_ADMIN_TOKEN=… node scripts/directus-credits-flows.mjs
const BASE = (process.env.DIRECTUS_URL || "https://directus-kips-u25134.vm.elestio.app").replace(/\/$/, "");
const TOKEN = process.env.DIRECTUS_ADMIN_TOKEN;

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text).data : null;
}

const GRANT = "SnapScoreCard — Grant scans";
const SYNC = "SnapScoreCard — Sync credits after adjustment";

// Remove earlier copies so the script can be re-run.
const existing = await api("GET", `/flows?fields=id,name&limit=-1`);
for (const f of existing.filter((f) => f.name === GRANT || f.name === SYNC)) await api("DELETE", `/flows/${f.id}`);

// Operations are linked by `resolve`, so create them from last to first.
async function chain(flowId, ops) {
  let next = null;
  for (const [i, op] of [...ops].reverse().entries()) {
    const created = await api("POST", "/operations", { ...op, flow: flowId, resolve: next, position_x: 19 + 18 * (ops.length - 1 - i), position_y: 1 });
    next = created.id;
  }
  await api("PATCH", `/flows/${flowId}`, { operation: next });
}

/* ---- 1. Sync balance after an adjustment ---- */
const sync = await api("POST", "/flows", {
  name: SYNC,
  icon: "sync",
  color: "#FF7A1A",
  description: "Recomputes a SnapScoreCard user's credits from the ledger after an adjustment row is added.",
  status: "active",
  trigger: "event",
  accountability: "all",
  options: { type: "action", scope: ["items.create"], collections: ["snapscorecard_ledger"] },
});
await chain(sync.id, [
  {
    name: "Only adjustments", key: "only_adjustments", type: "condition",
    options: { filter: { $trigger: { payload: { reason: { _eq: "adjustment" } } } } },
  },
  {
    name: "Sum ledger", key: "sum_ledger", type: "item-read",
    options: {
      collection: "snapscorecard_ledger", permissions: "$full",
      query: { aggregate: { sum: ["delta"] }, filter: { user: { _eq: "{{$trigger.payload.user}}" } } },
    },
  },
  {
    name: "Balance", key: "balance", type: "exec",
    options: { code: "module.exports = async function (data) {\n  var r = data.sum_ledger && data.sum_ledger[0];\n  return { value: parseInt((r && r.sum && r.sum.delta) || 0, 10) || 0 };\n};\n" },
  },
  {
    name: "Update user credits", key: "update_user", type: "item-update",
    options: { collection: "snapscorecard_users", permissions: "$full", emitEvents: false, key: ["{{$trigger.payload.user}}"], payload: { credits: "{{balance.value}}" } },
  },
  {
    name: "Set balance_after", key: "set_balance_after", type: "item-update",
    options: { collection: "snapscorecard_ledger", permissions: "$full", emitEvents: false, key: ["{{$trigger.key}}"], payload: { balance_after: "{{balance.value}}" } },
  },
]);

/* ---- 2. Grant scans button ---- */
const grant = await api("POST", "/flows", {
  name: GRANT,
  icon: "add_card",
  color: "#FF7A1A",
  description: "Adds (or removes, with a negative number) scan credits for one SnapScoreCard user.",
  status: "active",
  trigger: "manual",
  accountability: "all",
  options: {
    collections: ["snapscorecard_users"],
    location: "item",
    requireConfirmation: true,
    confirmationDescription: "Grant scans to this user",
    fields: [
      { field: "amount", type: "integer", name: "Scans", meta: { interface: "input", required: true, width: "half", note: "Use a negative number to take scans away." } },
      { field: "note", type: "string", name: "Note", meta: { interface: "input", width: "full", note: "Why, e.g. \"Refund for failed read\" or \"Tournament partner\"." } },
    ],
  },
});
await chain(grant.id, [
  {
    name: "Build ledger row", key: "build", type: "exec",
    options: {
      code: [
        "module.exports = async function (data) {",
        "  var b = (data.$trigger && data.$trigger.body) || {};",
        "  var keys = b.keys || [];",
        "  if (keys.length !== 1) throw new Error('Open one user and run Grant scans from its page.');",
        "  var n = parseInt(b.amount, 10);",
        "  if (!n || Math.abs(n) > 5000) throw new Error('Scans must be a whole number between -5000 and 5000, not 0.');",
        "  var who = (data.$accountability && data.$accountability.user) || 'admin';",
        "  return { user: keys[0], delta: n, reason: 'adjustment', ref: 'admin:' + Date.now() + ':' + keys[0], note: String(b.note || 'Manual grant').slice(0, 250) + ' (by ' + who + ')' };",
        "};",
        "",
      ].join("\n"),
    },
  },
  {
    name: "Add ledger row", key: "add_row", type: "item-create",
    options: { collection: "snapscorecard_ledger", permissions: "$full", emitEvents: true, payload: "{{build}}" },
  },
]);

console.log("Created flows:", GRANT, grant.id, "|", SYNC, sync.id);
