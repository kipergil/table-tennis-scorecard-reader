// Zero-dependency local server: serves ./public and POST /api/extract.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { extractScorecard, toHttpError } from "./lib/extract.js";

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const MAX_BODY = 10 * 1024 * 1024;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error("Body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === "/api/extract") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST" });
    try {
      const body = await readJson(req);
      const data = await extractScorecard(body);
      return sendJson(res, 200, { data });
    } catch (err) {
      if (err.status === 413) return sendJson(res, 413, { error: "Image is too large." });
      if (err instanceof SyntaxError) return sendJson(res, 400, { error: "Invalid JSON body." });
      const { status, message } = toHttpError(err);
      return sendJson(res, status, { error: message });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "Method not allowed" });
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(PUBLIC_DIR, rel.endsWith("/") ? join(rel, "index.html") : rel);
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: "Forbidden" });
  try {
    const content = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(req.method === "HEAD" ? undefined : content);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
});

server.listen(PORT, () => {
  console.log(`Scorecard Reader running at http://localhost:${PORT}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("Note: ANTHROPIC_API_KEY is not set; AI extraction will fail (demo mode still works).");
  }
});
