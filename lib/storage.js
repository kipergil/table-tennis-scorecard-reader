// Storage backends for public share links.
//   - Vercel Blob when BLOB_READ_WRITE_TOKEN is set (production on Vercel)
//   - local filesystem otherwise (./data/shares, or SHARE_DIR)
// Each share is a folder: card.json plus image files.
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const ID_RE = /^[A-Za-z0-9]{6,32}$/;
const FILE_RE = /^[a-z0-9-]{1,40}\.(jpg|png)$/;

function fsStorage(dir) {
  const root = resolve(dir);
  const folder = (id) => join(root, id);
  return {
    kind: "fs",
    async putFile(id, name, buffer) {
      await mkdir(folder(id), { recursive: true });
      await writeFile(join(folder(id), name), buffer);
      return `/api/share/${id}/${name}`;
    },
    async putRecord(id, record) {
      await mkdir(folder(id), { recursive: true });
      await writeFile(join(folder(id), "card.json"), JSON.stringify(record));
    },
    async getRecord(id) {
      try {
        return JSON.parse(await readFile(join(folder(id), "card.json"), "utf8"));
      } catch {
        return null;
      }
    },
    async getFile(id, name) {
      if (!ID_RE.test(id) || !FILE_RE.test(name)) return null;
      try {
        const buffer = await readFile(join(folder(id), name));
        return { buffer, contentType: name.endsWith(".png") ? "image/png" : "image/jpeg" };
      } catch {
        return null;
      }
    },
    async deleteFiles(id, names) {
      await Promise.all(names.map((n) => rm(join(folder(id), n), { force: true })));
    },
    async deleteShare(id) {
      await rm(folder(id), { recursive: true, force: true });
    },
  };
}

async function blobStorage() {
  const { put, head, del, list } = await import("@vercel/blob");
  const path = (id, name) => `shares/${id}/${name}`;
  return {
    kind: "blob",
    async putFile(id, name, buffer, contentType) {
      const res = await put(path(id, name), buffer, {
        access: "public",
        contentType,
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      return res.url;
    },
    async putRecord(id, record) {
      await put(path(id, "card.json"), JSON.stringify(record), {
        access: "public",
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: 60,
      });
    },
    async getRecord(id) {
      try {
        const meta = await head(path(id, "card.json"));
        // Cache-busting query so the Blob CDN never hands back an older card.json after an update.
        const res = await fetch(`${meta.url}?v=${Date.now()}`, { cache: "no-store" });
        return res.ok ? await res.json() : null;
      } catch {
        return null;
      }
    },
    async getFile() {
      return null; // Blob files are served from their own public URLs.
    },
    async deleteFiles(id, names) {
      if (names.length) await del(names.map((n) => path(id, n)));
    },
    async deleteShare(id) {
      const { blobs } = await list({ prefix: `shares/${id}/` });
      if (blobs.length) await del(blobs.map((b) => b.url));
    },
  };
}

let storagePromise;
export function getStorage() {
  if (!storagePromise) {
    storagePromise = (async () => {
      if (process.env.BLOB_READ_WRITE_TOKEN) return blobStorage();
      if (process.env.VERCEL) return null; // read-only filesystem: sharing needs Blob
      return fsStorage(process.env.SHARE_DIR || "data/shares");
    })();
  }
  return storagePromise;
}

export function isValidId(id) {
  return typeof id === "string" && ID_RE.test(id);
}
