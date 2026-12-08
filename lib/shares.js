// Public share links: create, update, read and delete shared scorecards.
// Links are unlisted (long random ids). The creator gets a secret token that is
// needed to update or delete the share; only its SHA-256 hash is stored.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { normalize } from "../public/js/model.js";
import { getStorage, isValidId } from "./storage.js";

const MAX_DATA_BYTES = 200_000;
const MAX_PHOTO_B64 = 7_000_000; // ~5 MB
const MAX_OG_B64 = 2_000_000; // ~1.5 MB
const SIZES = ["post", "square", "story"];
const THEMES = ["midnight", "court", "ball", "paper", "neon"];

export class ShareError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
function newId(len = 10) {
  const bytes = randomBytes(len);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}
const hash = (s) => createHash("sha256").update(String(s)).digest("hex");

function checkToken(record, token) {
  if (typeof token !== "string" || !token) return false;
  const a = Buffer.from(hash(token), "hex");
  const b = Buffer.from(record.tokenHash || "", "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function decodeJpeg(dataUrl, maxB64, label) {
  if (typeof dataUrl !== "string") throw new ShareError(`Missing ${label}.`);
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new ShareError(`${label} must be a JPEG data URL.`);
  if (m[1].length > maxB64) throw new ShareError(`${label} is too large.`, 413);
  const buf = Buffer.from(m[1], "base64");
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new ShareError(`${label} is not a valid JPEG.`);
  return buf;
}

function cleanData(data) {
  if (!data || typeof data !== "object") throw new ShareError("Missing scorecard data.");
  if (JSON.stringify(data).length > MAX_DATA_BYTES) throw new ShareError("Scorecard data is too large.", 413);
  const d = normalize(data);
  d.matches = d.matches.slice(0, 40).map((m) => ({ ...m, games: m.games.slice(0, 9) }));
  return d;
}

function cleanSocial(s = {}) {
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  return {
    size: SIZES.includes(s.size) ? s.size : "post",
    theme: THEMES.includes(s.theme) ? s.theme : "midnight",
    title: str(s.title, 60),
    message: str(s.message, 140),
    footer: str(s.footer, 60),
    showPhoto: s.showPhoto !== false,
    showGames: s.showGames !== false,
  };
}

async function storage() {
  const s = await getStorage();
  if (!s) throw new ShareError("Sharing isn't set up on this server. Add a Vercel Blob store (BLOB_READ_WRITE_TOKEN).", 503);
  return s;
}

export function publicView(record) {
  const { tokenHash, ogFile, ...rest } = record;
  return rest;
}

export async function createShare(body) {
  const store = await storage();
  const data = cleanData(body?.data);
  const social = cleanSocial(body?.social);
  const photo = decodeJpeg(body?.photo, MAX_PHOTO_B64, "Photo");
  const og = decodeJpeg(body?.og, MAX_OG_B64, "Preview image");

  const id = newId();
  const token = randomBytes(24).toString("base64url");
  const now = Date.now();
  const ogFile = `og-${now.toString(36)}.jpg`;
  const [photoUrl, ogUrl] = await Promise.all([
    store.putFile(id, "photo.jpg", photo, "image/jpeg"),
    store.putFile(id, ogFile, og, "image/jpeg"),
  ]);
  const record = { id, created: now, updated: now, data, social, photoUrl, ogUrl, ogFile, tokenHash: hash(token) };
  await store.putRecord(id, record);
  return { id, token, record: publicView(record) };
}

export async function getShare(id) {
  if (!isValidId(id)) return null;
  const store = await getStorage();
  if (!store) return null;
  return store.getRecord(id);
}

async function ownedRecord(id, token) {
  const record = await getShare(id);
  if (!record) throw new ShareError("This share link doesn't exist any more.", 404);
  if (!checkToken(record, token)) throw new ShareError("You don't have permission to change this share.", 403);
  return record;
}

export async function updateShare(id, token, body) {
  const store = await storage();
  const record = await ownedRecord(id, token);
  record.data = cleanData(body?.data);
  record.social = cleanSocial(body?.social);
  record.updated = Date.now();
  if (body?.og) {
    const og = decodeJpeg(body.og, MAX_OG_B64, "Preview image");
    // A new file name per version so social networks and CDNs don't serve a stale preview.
    // Earlier preview images are kept (chats that already unfurled the link still point at them);
    // "Stop sharing" deletes the whole folder.
    record.ogFile = `og-${record.updated.toString(36)}.jpg`;
    record.ogUrl = await store.putFile(id, record.ogFile, og, "image/jpeg");
  }
  await store.putRecord(id, record);
  return { id, record: publicView(record) };
}

export async function deleteShare(id, token) {
  const store = await storage();
  await ownedRecord(id, token);
  await store.deleteShare(id);
}

export async function getShareFile(id, name) {
  if (!isValidId(id)) return null;
  const store = await getStorage();
  return store ? store.getFile(id, name) : null;
}
