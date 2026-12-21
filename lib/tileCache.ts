// Small IndexedDB cache for downloaded elevation tiles (the terrarium PNGs
// plus their imagery-source attribution). Revisiting a place then needs no
// network at all, and a selection half-downloaded before going offline keeps
// what it already got. Best-effort: every IndexedDB failure is ignored
// (private mode, no indexedDB, quota) and the caller just fetches the tile.

const DB_NAME = "i2stl-tiles";
const DB_VERSION = 1;
const STORE = "tiles";
/** Oldest entries are evicted beyond this many cached tiles. */
export const MAX_CACHED_TILES = 600;

export interface CachedTile {
  blob: Blob;
  sources: string[];
}

interface TileRecord {
  key: string;
  blob: Blob;
  sources: string[];
  at: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: "key" });
          store.createIndex("at", "at");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

/** Return a cached tile's PNG blob + attribution, or null on a miss. */
export async function getCachedTile(key: string): Promise<CachedTile | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE, "readonly");
    const record = await requestToPromise<TileRecord | undefined>(
      tx.objectStore(STORE).get(key)
    );
    if (!record || !(record.blob instanceof Blob)) return null;
    return { blob: record.blob, sources: record.sources ?? [] };
  } catch {
    return null;
  }
}

/** Store a tile PNG (fire-and-forget friendly; failures are swallowed). */
export async function putCachedTile(
  key: string,
  blob: Blob,
  sources: string[]
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.put({ key, blob, sources, at: Date.now() } satisfies TileRecord);
    // Evict the oldest entries once the cache grows past the cap.
    const count = await requestToPromise(store.count());
    if (count !== null && count > MAX_CACHED_TILES) {
      const excess = count - MAX_CACHED_TILES;
      let deleted = 0;
      const cursorReq = store.index("at").openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || deleted >= excess) return;
        cursor.delete();
        deleted++;
        cursor.continue();
      };
    }
  } catch {
    /* cache is best-effort */
  }
}

/** Clear every cached tile (used by tests / a future "clear cache" action). */
export async function clearCachedTiles(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
  } catch {
    /* ignore */
  }
}
