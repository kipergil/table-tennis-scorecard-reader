// Framework-agnostic request handling shared by server.js and the Vercel functions.
// handle() takes a plain request description and returns { status, headers, body }.
import { extractScorecard, toHttpError } from "./extract.js";
import { createShare, deleteShare, getShare, getShareFile, publicView, updateShare, ShareError } from "./shares.js";
import { renderNotFound, renderSharePage } from "./sharePage.js";
import { rateLimit } from "./ratelimit.js";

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
  if (err instanceof ShareError) return json(err.status, { error: err.message });
  const { status, message } = toHttpError(err);
  return json(status, { error: message });
}

/**
 * @param {{ method: string, pathname: string, headers: Record<string,string>, readBody: () => Promise<any>, ip?: string }} req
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
      return json(200, { data: await extractScorecard((await req.readBody()) || {}) });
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
      ip: req.socket?.remoteAddress,
    });
    const r = out || json(404, { error: "Not found" });
    res.statusCode = r.status;
    for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
    res.end(r.body);
  };
}
