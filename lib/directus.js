// Minimal Directus REST client for the SnapScoreCard service account.
// Only the snapscorecard_* collections are reachable with DIRECTUS_SERVICE_TOKEN.

export class DirectusError extends Error {
  constructor(status, code, message) {
    super(message || `Directus error ${status}`);
    this.status = status;
    this.code = code;
  }
}

const base = () => (process.env.DIRECTUS_URL || "").replace(/\/$/, "");

async function call(method, path, body) {
  const res = await fetch(base() + path, {
    method,
    headers: {
      authorization: `Bearer ${process.env.DIRECTUS_SERVICE_TOKEN}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  let out = {};
  try { out = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const e = out.errors?.[0];
    throw new DirectusError(res.status, e?.extensions?.code, e?.message);
  }
  return out.data;
}

const qs = (params = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    p.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
};

const C = (name) => `/items/snapscorecard_${name}`;

export const db = {
  list: (coll, params) => call("GET", C(coll) + qs(params)),
  first: async (coll, filter, params = {}) => (await call("GET", C(coll) + qs({ ...params, filter, limit: 1 })))?.[0] || null,
  get: (coll, id, params) => call("GET", `${C(coll)}/${id}${qs(params)}`),
  create: (coll, item) => call("POST", C(coll), item),
  createMany: (coll, items) => call("POST", C(coll) + "?fields=id", items),
  update: (coll, id, patch) => call("PATCH", `${C(coll)}/${id}`, patch),
  count: async (coll, filter) => {
    const rows = await call("GET", C(coll) + qs({ filter, "aggregate[count]": "*" }));
    return Number(rows?.[0]?.count ?? 0);
  },
  sum: async (coll, field, filter) => {
    const rows = await call("GET", C(coll) + qs({ filter, [`aggregate[sum]`]: field }));
    return Number(rows?.[0]?.sum?.[field] ?? 0);
  },
};

export const isUniqueViolation = (err) => err instanceof DirectusError && err.code === "RECORD_NOT_UNIQUE";
