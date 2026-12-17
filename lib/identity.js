// Who is calling: a Clerk-signed-in user (verified session JWT) and/or an anonymous device.
// No Clerk secret key is needed: session tokens are checked against the instance's public JWKS.
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as cryptoVerify } from "node:crypto";

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const hmac = (label, value) => createHmac("sha256", process.env.DEVICE_SECRET || "").update(`${label}:${value}`).digest();

/* ---------------- Clerk session tokens ---------------- */

// pk_test_aGFyZHkt…k$ → "hardy-beetle-246.clerk.accounts.dev"
export function clerkFrontendApi(pk = process.env.CLERK_PUBLISHABLE_KEY || "") {
  const enc = pk.split("_")[2];
  if (!enc) return "";
  try { return Buffer.from(enc, "base64").toString("utf8").replace(/\$$/, ""); } catch { return ""; }
}

let jwks = { host: "", keys: new Map(), fetchedAt: 0 };

async function keyFor(kid) {
  const host = clerkFrontendApi();
  if (!host) return null;
  const fresh = jwks.host === host && jwks.keys.has(kid);
  if (fresh) return jwks.keys.get(kid);
  if (jwks.host === host && Date.now() - jwks.fetchedAt < 60_000) return null; // unknown kid, refetched recently
  const res = await fetch(`https://${host}/.well-known/jwks.json`);
  if (!res.ok) throw new Error(`JWKS fetch failed (${res.status})`);
  const { keys = [] } = await res.json();
  jwks = { host, keys: new Map(keys.map((k) => [k.kid, createPublicKey({ key: k, format: "jwk" })])), fetchedAt: Date.now() };
  return jwks.keys.get(kid) || null;
}

/** Returns { userId, email } for a valid Clerk session token, otherwise null. */
export async function verifyClerkToken(token, requestHost) {
  const parts = (token || "").split(".");
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  } catch { return null; }
  if (header.alg !== "RS256" || !header.kid) return null;
  const key = await keyFor(header.kid);
  if (!key) return null;
  const ok = cryptoVerify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"));
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000), skew = 10;
  if (typeof payload.exp !== "number" || payload.exp < now - skew) return null;
  if (typeof payload.nbf === "number" && payload.nbf > now + skew) return null;
  if (payload.iss !== `https://${clerkFrontendApi()}`) return null;
  // azp is the origin the token was minted for: it must be this site.
  if (payload.azp && requestHost) {
    let azpHost = "";
    try { azpHost = new URL(payload.azp).host; } catch { return null; }
    if (azpHost !== requestHost) return null;
  }
  if (!payload.sub) return null;
  return { userId: payload.sub, email: typeof payload.email === "string" ? payload.email : "" };
}

/* ---------------- anonymous devices ---------------- */

// Token handed to the browser: "d1.<random id>.<signature>". Only its hash is stored.
export function newDeviceToken() {
  const id = b64url(randomBytes(16));
  return `d1.${id}.${b64url(hmac("device", id)).slice(0, 22)}`;
}

/** Returns the stored hash for a valid device token, otherwise "". */
export function deviceHash(token) {
  const m = /^d1\.([A-Za-z0-9_-]{16,32})\.([A-Za-z0-9_-]{22})$/.exec(token || "");
  if (!m) return "";
  const expected = Buffer.from(b64url(hmac("device", m[1])).slice(0, 22));
  const given = Buffer.from(m[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "";
  return hmac("device-hash", m[1]).toString("hex").slice(0, 40);
}

export const ipHash = (ip) => hmac("ip", ip || "unknown").toString("hex").slice(0, 40);
