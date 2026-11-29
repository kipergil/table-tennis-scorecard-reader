// Vercel serverless function: same contract as the local server's /api/extract.
import { extractScorecard, toHttpError } from "../lib/extract.js";

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const data = await extractScorecard(body || {});
    return res.status(200).json({ data });
  } catch (err) {
    const { status, message } = toHttpError(err);
    return res.status(status).json({ error: message });
  }
}
