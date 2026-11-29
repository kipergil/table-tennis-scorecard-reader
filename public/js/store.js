// Tiny IndexedDB wrapper for the on-device history (photos are too big for localStorage).
const DB_NAME = "rallysheet";
const STORE = "cards";
const MAX_ITEMS = 60;

let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("updated", "updated");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const result = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(result?.result ?? result);
        t.onerror = () => reject(t.error);
      })
  );
}

export async function listCards() {
  try {
    const all = await tx("readonly", (s) => s.getAll());
    return all.sort((a, b) => b.updated - a.updated);
  } catch {
    return [];
  }
}

export async function getCard(id) {
  try {
    return await tx("readonly", (s) => s.get(id));
  } catch {
    return undefined;
  }
}

export async function saveCard(card) {
  try {
    await tx("readwrite", (s) => s.put(card));
    const all = await listCards();
    if (all.length > MAX_ITEMS) {
      await tx("readwrite", (s) => all.slice(MAX_ITEMS).forEach((c) => s.delete(c.id)));
    }
  } catch (e) {
    console.warn("Could not save to history", e);
  }
}

export async function deleteCard(id) {
  try { await tx("readwrite", (s) => s.delete(id)); } catch { /* ignore */ }
}

export async function clearCards() {
  try { await tx("readwrite", (s) => s.clear()); } catch { /* ignore */ }
}
