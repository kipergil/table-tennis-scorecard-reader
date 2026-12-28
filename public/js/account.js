// Scan allowance, Clerk sign-in and scan-pack checkout.
// When the server has no billing configured (/api/me says billing: false) everything here stays
// hidden and scans are unlimited, as before.

const DEVICE_KEY = "snapscorecard.device";
// clerk-js and its separate UI bundle, pinned to a pair released together.
const CLERK_JS_VERSION = "6.47.0";
const CLERK_UI_VERSION = "1.45.0";

export const account = {
  billing: false,
  payments: "off", // off | test | live
  free_total: 3,
  free_left: 3,
  signed_in: false,
  email: "",
  credits: 0,
  packages: [],
  clerk: null,
};

const listeners = new Set();
export const onAccountChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn(account));

function readDevice() {
  try { return localStorage.getItem(DEVICE_KEY) || ""; } catch { return ""; }
}
function writeDevice(token) {
  try { localStorage.setItem(DEVICE_KEY, token); } catch { /* private mode: a new id each visit */ }
  memoryDevice = token;
}
let memoryDevice = readDevice();

/* ---------------- first-touch campaign + product events ---------------- */

// First-touch campaign label (?utm_source=instagram), kept so a later sign-up can be credited to it.
const UTM_KEY = "snapscorecard.utm";
let utmSource = "";
try {
  const fromUrl = new URLSearchParams(location.search).get("utm_source");
  utmSource = localStorage.getItem(UTM_KEY) || "";
  if (!utmSource && fromUrl && /^[\w.\-+]{1,64}$/.test(fromUrl)) {
    utmSource = fromUrl.toLowerCase();
    localStorage.setItem(UTM_KEY, utmSource);
  }
} catch { /* storage blocked */ }

/**
 * Counts an action anonymously in our own Umami: a fixed name plus short labels, nothing about who
 * did it. New names must also be added to the snapUmami allowlist in index.html.
 */
export function count(name, labels = {}) {
  const data = Object.fromEntries(Object.entries(labels).filter(([, v]) => typeof v === "string" && /^[\w.\-+]{1,32}$/.test(v)));
  let tries = 0;
  const send = () => {
    if (window.umami) {
      try { window.umami.track((d) => ({ ...d, url: location.pathname, title: "SnapScoreCard", referrer: "", name, data })); } catch { /* optional */ }
    } else if (++tries < 20) setTimeout(send, 500);
  };
  send();
}

const isReload = () => performance.getEntriesByType?.("navigation")[0]?.type === "reload";
let signUpCounted = false;
/** A new member's first arrival: the account was made in the last two minutes. */
function countSignUp(user) {
  if (signUpCounted || !user?.createdAt || Date.now() - Number(user.createdAt) > 120000 || isReload()) return;
  signUpCounted = true;
  count("sign_up");
}

/**
 * Logs a product event (fixed labels only: never names, scores or photos). Fire-and-forget.
 * `sport` is a sport id, `detail` a short label such as an export format or pack code.
 */
export function track(type, { sport, detail } = {}) {
  count(type, { sport, detail });
  if (!account.billing) return;
  authHeaders()
    .then((h) => fetch("api/events", {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json", ...h },
      body: JSON.stringify({ events: [{ type, sport, detail }] }),
    }))
    .catch(() => {});
}

/** Headers that identify this browser (and the signed-in user) to the API. */
export async function authHeaders() {
  const h = {};
  if (memoryDevice) h["x-device"] = memoryDevice;
  if (utmSource) h["x-utm-source"] = utmSource;
  const session = account.clerk?.session;
  if (session) {
    try {
      const token = await session.getToken();
      if (token) h.authorization = `Bearer ${token}`;
    } catch { /* offline or signed out meanwhile */ }
  }
  return h;
}

/** Applies an account summary from the API (from /api/me or a successful scan). */
export function applyAccount(data = {}) {
  for (const k of ["free_total", "free_left", "signed_in", "email", "credits"]) if (k in data) account[k] = data[k];
  emit();
}

export async function refreshAccount(query = "") {
  let res;
  try {
    res = await fetch(`api/me${query}`, { headers: await authHeaders() });
  } catch { return null; }
  if (!res.ok) return null; // static hosting or an old server: stay in unlimited mode
  const data = await res.json().catch(() => ({}));
  account.billing = Boolean(data.billing);
  if (!account.billing) { emit(); return data; }
  if (data.device_token) writeDevice(data.device_token);
  account.payments = data.payments || "off";
  account.packages = data.packages || [];
  applyAccount(data);
  if (data.recovered) window.dispatchEvent(new CustomEvent("scans-recovered", { detail: data.recovered }));
  if (!account.clerk && data.clerk_publishable_key) loadClerk(data.clerk_publishable_key);
  return data;
}

/* ---------------- Clerk ---------------- */

let clerkReady;
function loadClerk(pk) {
  if (clerkReady) return clerkReady;
  const host = atob(pk.split("_")[2] || "").replace(/\$$/, "");
  const script = (src, attrs = {}) => new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement("script"), { src, async: true, crossOrigin: "anonymous" });
    Object.assign(s.dataset, attrs);
    s.onload = resolve;
    s.onerror = () => reject(new Error("Couldn't load sign-in. Check your connection and try again."));
    document.head.appendChild(s);
  });
  clerkReady = (async () => {
    await Promise.all([
      script(`https://${host}/npm/@clerk/ui@${CLERK_UI_VERSION}/dist/ui.browser.js`),
      script(`https://${host}/npm/@clerk/clerk-js@${CLERK_JS_VERSION}/dist/clerk.browser.js`, { clerkPublishableKey: pk }),
    ]);
    const clerk = window.Clerk;
    await clerk.load({
      ui: { ClerkUI: window.__internal_ClerkUICtor },
      appearance: { variables: { colorPrimary: "#ff7a1a", borderRadius: "12px" } },
    });
    account.clerk = clerk;
    let lastUser = clerk.user?.id || null;
    countSignUp(clerk.user);
    if (lastUser) refreshAccount();
    clerk.addListener(({ user }) => {
      const id = user?.id || null;
      if (id === lastUser) return;
      lastUser = id;
      countSignUp(user);
      refreshAccount();
    });
    return clerk;
  })();
  clerkReady.catch(() => { clerkReady = null; });
  return clerkReady;
}

export async function signIn(mode = "in") {
  track(mode === "up" ? "signup_prompt" : "signin_prompt");
  const clerk = account.clerk || (await loadClerk((await refreshAccount())?.clerk_publishable_key || ""));
  if (mode === "up") clerk.openSignUp({});
  else clerk.openSignIn({});
}

export async function signOut() {
  await account.clerk?.signOut();
  account.signed_in = false;
  account.email = "";
  account.credits = 0;
  await refreshAccount();
}

/* ---------------- checkout ---------------- */

export async function startCheckout(code) {
  track("checkout_start", { detail: code });
  const res = await fetch("api/checkout", {
    method: "POST",
    headers: { "content-type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify({ package: code }),
  });
  const out = await res.json().catch(() => ({}));
  if (res.status === 401) { await signIn("in"); throw new Error("Please sign in first, then pick your pack again."); }
  if (!res.ok || !out.url) throw new Error(out.error || `Checkout failed (${res.status}).`);
  location.href = out.url;
}

/** After returning from Stripe: waits until the payment is confirmed and the scans are added. */
export async function confirmCheckout(sessionId, { tries = 12, delay = 2000 } = {}) {
  if (!account.clerk) {
    await refreshAccount(); // loads sign-in, which restores the session the checkout belongs to
    try { await clerkReady; } catch { /* sign-in failed to load */ }
  }
  for (let i = 0; i < tries; i++) {
    const data = await refreshAccount(`?session_id=${encodeURIComponent(sessionId)}`);
    const st = data?.checkout?.status;
    if (st && st !== "pending") return data.checkout;
    await new Promise((r) => setTimeout(r, delay));
  }
  return { status: "pending" };
}

/* ---------------- formatting ---------------- */

export function money(minor, currency = "gbp") {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(minor / 100);
}
export function perScan(minor, scans, currency = "gbp") {
  const p = minor / scans;
  if (currency.toLowerCase() === "gbp" && p < 100) return `${p < 10 ? p.toFixed(1) : Math.round(p)}p per scan`;
  return `${money(Math.round(p), currency)} per scan`;
}
