// IndexedDB store for the last image uploaded to each image-based tool
// (Image → 3D, Coaster, Drawers decoration, Terrain heightmap). A reload — or
// reopening the installed app offline — then restores the picture along with
// the settings that already live in localStorage.
//
// Best-effort: without IndexedDB (private mode, quota, SSR) every call is a
// no-op and the tools behave exactly as before.

const DB_NAME = "i2stl-projects";
const DB_VERSION = 1;
const STORE = "images";

export type ImageTool =
  | "image"
  | "coaster"
  | "drawers-decor"
  | "terrain-heightmap";

export interface StoredToolImage {
  /** Base name without extension (what the page shows as the file name). */
  name: string;
  blob: Blob;
  updatedAt: number;
}

interface ImageRecord extends StoredToolImage {
  tool: ImageTool;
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
          db.createObjectStore(STORE, { keyPath: "tool" });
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

/** Remember the image most recently uploaded to a tool. */
export async function saveToolImage(
  tool: ImageTool,
  name: string,
  blob: Blob
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({
      tool,
      name,
      blob,
      updatedAt: Date.now(),
    } satisfies ImageRecord);
  } catch {
    /* storage full / unavailable — the tool still works, it just won't remember */
  }
}

/** The image last uploaded to a tool, or null when nothing is saved. */
export async function loadToolImage(
  tool: ImageTool
): Promise<StoredToolImage | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE, "readonly");
    const record = await new Promise<ImageRecord | undefined>((resolve) => {
      const req = tx.objectStore(STORE).get(tool);
      req.onsuccess = () => resolve(req.result as ImageRecord | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (!record || !(record.blob instanceof Blob)) return null;
    return { name: record.name, blob: record.blob, updatedAt: record.updatedAt };
  } catch {
    return null;
  }
}

/** Forget the stored image for a tool. */
export async function clearToolImage(tool: ImageTool): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(tool);
  } catch {
    /* ignore */
  }
}
