// Zero-dependency local server: serves ./public plus the API and share pages from lib/router.js.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "./lib/router.js";

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const MAX_BODY = 12 * 1024 * 1024;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function send(res, { status, headers, body }, head = false) {
  res.writeHead(status, headers);
  res.end(head ? undefined : body);
}

async function readRaw(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error("Body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const raw = await readRaw(req);
  return raw.length ? JSON.parse(raw.toString("utf8")) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const isHead = req.method === "HEAD";

  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/s/") || url.pathname === "/guides" || url.pathname.startsWith("/guides/")) {
    try {
      const out = await handle({
        method: isHead ? "GET" : req.method,
        pathname: url.pathname,
        headers: req.headers,
        readBody: () => readJson(req),
        readRaw: () => readRaw(req),
        query: url.searchParams,
        ip: req.socket.remoteAddress,
      });
      if (out) return send(res, out, isHead);
    } catch (err) {
      if (err.status === 413) {
        return send(res, { status: 413, headers: { "content-type": "application/json" }, body: '{"error":"Request is too large."}' });
      }
      throw err;
    }
    return send(res, { status: 404, headers: { "content-type": "application/json" }, body: '{"error":"Not found"}' });
  }

  if (req.method !== "GET" && !isHead) {
    return send(res, { status: 405, headers: { "content-type": "application/json" }, body: '{"error":"Method not allowed"}' });
  }
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(PUBLIC_DIR, rel.endsWith("/") ? join(rel, "index.html") : rel);
  if (!file.startsWith(PUBLIC_DIR)) return send(res, { status: 403, headers: {}, body: "Forbidden" });
  try {
    const content = await readFile(file);
    send(res, { status: 200, headers: { "content-type": TYPES[extname(file)] || "application/octet-stream" }, body: content }, isHead);
  } catch {
    send(res, { status: 404, headers: { "content-type": "text/plain" }, body: "Not found" });
  }
});

server.listen(PORT, () => {
  console.log(`SnapScoreCard running at http://localhost:${PORT}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("Note: ANTHROPIC_API_KEY is not set; AI extraction will fail (the sample card still works).");
  }
});
