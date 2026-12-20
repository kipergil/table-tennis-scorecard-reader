// Framework-agnostic request handling shared by server.js and the Vercel functions.
// handle() takes a plain request description and returns { status, headers, body }.
import { extractScorecard, toHttpError } from "./extract.js";
import { createShare, deleteShare, getShare, getShareFile, publicView, updateShare, ShareError } from "./shares.js";
import { renderNotFound, renderSharePage } from "./sharePage.js";
import { rateLimit } from "./ratelimit.js";
import { accountSummary, billingEnabled, finishScan, getDevice, getUser, identify, listPackages, PaymentRequired, refundScan, reserveScan } from "./credits.js";
import { deviceHash, newDeviceToken } from "./identity.js";
import { cleanEvents, recordEvents } from "./events.js";
import { db } from "./directus.js";
import { SPORT_IDS } from "../public/js/sports.js";
import { checkoutStatus, CheckoutError, createCheckout, handleEvent, reconcileOrders, stripeEnabled, stripeLive, verifyWebhook } from "./stripe.js";

const NO_CONTENT = { status: 204, headers: { "cache-control": "no-store" }, body: "" };
const json = (status, body, headers = {}) => ({
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  body: JSON.stringify(body),
});
const html = (status, body, cache = "no-store") => ({
  status,
  headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache },
  body,
});

export function originFrom(headers) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, "");
  const proto = (headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const host = (headers["x-forwarded-host"] || headers.host || "localhost").split(",")[0].trim();
  return `${proto}://${host}`;
}

function clientIp(headers, fallback) {
  return (headers["x-forwarded-for"] || "").split(",")[0].trim() || fallback || "unknown";
}

function bearer(headers) {
  const m = /^Bearer\s+(.+)$/i.exec(headers.authorization || "");
  return m ? m[1].trim() : "";
}

function errorResponse(err) {
  if (err instanceof ShareError || err instanceof CheckoutError) return json(err.status, { error: err.message });
  if (err instanceof PaymentRequired) return json(402, { error: err.message, code: err.code });
  const { status, message } = toHttpError(err);
  return json(status, { error: message });
}

/**
 * @param {{ method: string, pathname: string, headers: Record<string,string>, readBody: () => Promise<any>, readRaw?: () => Promise<Buffer>, query?: URLSearchParams, ip?: string }} req
 * @returns {Promise<{status:number, headers:Record<string,string>, body:string|Buffer} | null>} null when no route matches
 */
export async function handle(req) {
  const { method, pathname, headers } = req;
  const ip = clientIp(headers, req.ip);
  let m;

  try {
    if (pathname === "/api/extract") {
      if (method !== "POST") return json(405, { error: "Use POST" });
      if (!rateLimit(`extract:${ip}`, 30, 3600)) return json(429, { error: "Too many uploads. Please wait a bit and retry." });
      const body = (await req.readBody()) || {};
      // TEMPORARY speed benchmark: preview builds only, with a secret token. No billing or logging.
      const bench = process.env.VERCEL_ENV === "preview" && process.env.BENCH_TOKEN && headers["x-bench-token"] === process.env.BENCH_TOKEN;
      if (bench) {
        const meta = {}, t = Date.now();
        const data = await extractScorecard(body, meta, body.bench || {});
        return json(200, { data, ms: Date.now() - t, meta });
      }
      if (!billingEnabled()) return json(200, { data: await extractScorecard(body) });

      const who = await identify(headers, ip);
      if (who.tokenRejected) return json(401, { error: "Your sign-in has expired. Please sign in again.", code: "signed_out" });
      if (!who.deviceHash) return json(400, { error: "Please reload the page and try again.", code: "no_device" });
      const ticket = await reserveScan(who, { sportHint: SPORT_IDS.includes(body.sport) ? body.sport : null });
      const t0 = Date.now();
      const meta = {};
      let data;
      try {
        data = await extractScorecard(body, meta);
      } catch (err) {
        await refundScan(ticket, err, Date.now() - t0, meta).catch((e) => console.error("refund failed", e));
        throw err;
      }
      const matches = Array.isArray(data.matches) ? data.matches.length : null;
      await finishScan(ticket, { sport: data.sport, matches, ms: Date.now() - t0, meta }).catch((e) => console.error("finishScan failed", e));
      const account = await accountSummary(who, { device: await getDevice(who.deviceHash, who.ipHash), user: ticket.user && (await getUser(who.claims)) });
      return json(200, { data, account, charged: ticket.kind });
    }

    if (pathname === "/api/events") {
      if (method !== "POST") return json(405, { error: "Use POST" });
      // Fire-and-forget from the browser: always answer 204 so tracking never shows an error.
      if (!billingEnabled() || !rateLimit(`events:${ip}`, 120, 3600)) return NO_CONTENT;
      const events = cleanEvents(await req.readBody().catch(() => null));
      if (!events.length) return NO_CONTENT;
      const who = await identify(headers, ip);
      const user = who.claims ? await db.first("users", { clerk_user_id: { _eq: who.claims.userId } }, { fields: "id" }) : null;
      if (!user && !who.deviceHash) return NO_CONTENT;
      await recordEvents(events, { user, deviceHash: who.deviceHash, utmSource: who.utmSource }).catch((e) => console.error("events", e.message));
      return NO_CONTENT;
    }

    if (pathname === "/api/me") {
      if (method !== "GET") return json(405, { error: "Use GET" });
      if (!billingEnabled()) return json(200, { billing: false });
      const who = await identify(headers, ip);
      const fresh = who.deviceHash ? null : newDeviceToken();
      if (fresh) who.deviceHash = deviceHash(fresh);
      const out = {
        billing: true,
        clerk_publishable_key: process.env.CLERK_PUBLISHABLE_KEY,
        payments: stripeEnabled() ? (stripeLive() ? "live" : "test") : "off",
        ...(fresh ? { device_token: fresh } : {}),
        token_rejected: who.tokenRejected,
        ...(await accountSummary(who)),
        packages: (await listPackages()).map(({ code, name, scans, price_minor, currency, badge }) => ({ code, name, scans, price_minor, currency, badge })),
      };
      if (who.claims) {
        const user = await getUser(who.claims);
        const sessionId = req.query?.get("session_id");
        if (sessionId) out.checkout = await checkoutStatus(user, sessionId).catch((e) => { console.error("checkoutStatus", e); return null; });
        else out.recovered = await reconcileOrders(user).catch((e) => { console.error("reconcileOrders", e); return 0; });
        if (out.checkout?.status === "paid" || out.recovered) out.credits = (await getUser(who.claims)).credits;
      }
      return json(200, out);
    }

    if (pathname === "/api/checkout") {
      if (method !== "POST") return json(405, { error: "Use POST" });
      if (!billingEnabled()) return json(503, { error: "Payments aren't available here." });
      if (!rateLimit(`checkout:${ip}`, 20, 3600)) return json(429, { error: "Too many checkout attempts. Please wait a bit." });
      const who = await identify(headers, ip);
      if (!who.claims) return json(401, { error: "Please sign in to buy scans.", code: "signed_out" });
      const { package: code } = (await req.readBody()) || {};
      const pkg = (await listPackages()).find((p) => p.code === code);
      if (!pkg) return json(400, { error: "Unknown scan pack." });
      const user = await getUser(who.claims);
      return json(200, { url: await createCheckout(user, pkg, originFrom(headers)) });
    }

    if (pathname === "/api/stripe-webhook") {
      if (method !== "POST") return json(405, { error: "Use POST" });
      const event = verifyWebhook(await req.readRaw(), headers["stripe-signature"]);
      if (!event) return json(400, { error: "Invalid signature" });
      try {
        await handleEvent(event);
      } catch (err) {
        console.error(`Stripe webhook ${event.type} ${event.id} failed:`, err);
        return json(500, { error: "Webhook handling failed" }); // Stripe retries
      }
      return json(200, { received: true });
    }

    if (pathname === "/api/share") {
      if (method !== "POST") return json(405, { error: "Use POST" });
      if (!rateLimit(`share:${ip}`, 20, 3600)) return json(429, { error: "Too many share links created. Please wait a bit." });
      const created = await createShare(await req.readBody());
      return json(201, { ...created, url: `${originFrom(headers)}/s/${created.id}` });
    }

    if ((m = /^\/api\/share\/([A-Za-z0-9]+)\/([a-z0-9-]+\.(?:jpg|png))$/.exec(pathname))) {
      if (method !== "GET" && method !== "HEAD") return json(405, { error: "Use GET" });
      const file = await getShareFile(m[1], m[2]);
      if (!file) return json(404, { error: "Not found" });
      return { status: 200, headers: { "content-type": file.contentType, "cache-control": "public, max-age=86400" }, body: file.buffer };
    }

    if ((m = /^\/api\/share\/([A-Za-z0-9]+)$/.exec(pathname))) {
      const id = m[1];
      if (method === "GET") {
        const record = await getShare(id);
        return record ? json(200, { record: publicView(record) }) : json(404, { error: "Not found" });
      }
      if (method === "PUT") {
        const updated = await updateShare(id, bearer(headers), await req.readBody());
        return json(200, { ...updated, url: `${originFrom(headers)}/s/${id}` });
      }
      if (method === "DELETE") {
        await deleteShare(id, bearer(headers));
        return json(200, { deleted: true });
      }
      return json(405, { error: "Method not allowed" });
    }

    if ((m = /^\/s\/([^/]+)\/?$/.exec(pathname))) {
      if (method !== "GET" && method !== "HEAD") return json(405, { error: "Use GET" });
      const record = await getShare(m[1]);
      if (!record) return html(404, renderNotFound());
      // Not edge-cached: an owner's "Update link" must show up for the next visitor straight away.
      return html(200, renderSharePage(record, originFrom(headers)), "no-store");
    }
  } catch (err) {
    if (err instanceof SyntaxError) return json(400, { error: "Invalid JSON body." });
    return errorResponse(err);
  }
  return null;
}

// Adapter for Vercel's Node runtime (req.body is already parsed JSON).
export function vercelHandler(pathnameFor) {
  return async (req, res) => {
    const out = await handle({
      method: req.method,
      pathname: pathnameFor(req),
      headers: req.headers,
      readBody: async () => (typeof req.body === "string" ? JSON.parse(req.body) : req.body),
      // The webhook needs the exact bytes Stripe signed, so read the stream before anything parses it.
      readRaw: async () => {
        const chunks = [];
        for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
        return Buffer.concat(chunks);
      },
      query: new URL(req.url || "/", "http://x").searchParams,
      ip: req.socket?.remoteAddress,
    });
    const r = out || json(404, { error: "Not found" });
    res.statusCode = r.status;
    for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
    res.end(r.body);
  };
}
