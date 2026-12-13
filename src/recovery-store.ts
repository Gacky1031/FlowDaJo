import type { Project } from "./types";

export interface Recovery {
  schema: "flowdesk-recovery/1";
  savedAt: number;
  project: Project;
  projectPath: string | null;
  sampleId: string;
  fileVersion?: string;
}

const legacyKey = "flowdesk-unsaved-project-v1";
const prefix = "flowdajo-recovery-";
const storeName = "snapshots";
let database: Promise<IDBDatabase> | undefined;
function connect() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("flowdajo-recovery", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transact<T>(operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await connect();
  return new Promise<T>((resolve,reject) => {
    const tx = db.transaction(storeName,"readwrite");
    const req = operation(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

// A different key per open analysis prevents one window's Save from clearing
// another window's crash recovery. Serialize writes and deletes in issue order.
let queue: Promise<unknown> = Promise.resolve();
function enqueue(task: () => Promise<void>) {
  const next = queue.then(task,task);
  queue = next.catch(() => {});
  return next;
}
export function putRecovery(key: string, snapshot: Recovery) {
  return enqueue(async () => {
    try {
      await transact(store => store.put({key,snapshot},key));
    } catch {
      localStorage.setItem(key,JSON.stringify(snapshot));
      return;
    }
    try { localStorage.removeItem(key); } catch { /* IndexedDB is primary. */ }
  });
}
export function deleteRecovery(key:string) {
  return enqueue(async () => {
    try { await transact(store => store.delete(key)); } catch { /* fallback */ }
    try { localStorage.removeItem(key); } catch { /* unavailable */ }
  });
}
export function recoveryKey() { return prefix + crypto.randomUUID(); }
export async function pendingRecoveries() {
  const rows = new Map<string,Recovery>();
  try {
    const saved = await transact(store => store.getAll());
    for (const {key,snapshot} of saved) rows.set(key,snapshot);
  } catch { /* older WebViews may only support localStorage */ }
  try {
    for (const key of Object.keys(localStorage)) {
      if (key !== legacyKey && !key.startsWith(prefix)) continue;
      try {
        const snapshot = JSON.parse(localStorage.getItem(key)!);
        if (snapshot?.savedAt > (rows.get(key)?.savedAt ?? 0)) rows.set(key,snapshot);
      } catch { /* skip damaged entries */ }
    }
  } catch { /* unavailable */ }
  const valid = [...rows].filter(([key,s]) => {
    if (s?.schema !== "flowdesk-recovery/1" || s.project?.schema !== "flowdesk-r/1" ||
        !Array.isArray(s.project.samples) || !Number.isFinite(s.savedAt)) return false;
    if (Date.now() - s.savedAt > 30*86400000) { void deleteRecovery(key); return false; }
    return true;
  });
  return valid.sort((a,b) => b[1].savedAt - a[1].savedAt);
}
