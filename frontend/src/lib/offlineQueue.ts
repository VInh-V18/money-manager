/**
 * Hang doi thao tac offline (IndexedDB): giao dich nhap khi mat mang duoc luu lai
 * kem idempotency key, tu dong gui khi co mang. Server da chong trung theo
 * idempotency key nen gui lai nhieu lan van chi tao 1 giao dich.
 */
export interface QueuedOperation {
  id: string; // dung lam Idempotency-Key
  /** nguoi tao: chi dong bo khi dung nguoi nay dang dang nhap */
  userId?: number;
  method: "post";
  url: string;
  body: Record<string, unknown>;
  label: string;
  amount?: number;
  currency?: string;
  createdAt: string;
  /** thu tu tao (on dinh ca khi tao nhieu cai trong cung 1 ms) */
  seq: number;
  attempts: number;
  status: "pending" | "failed";
  lastError?: string;
}

const DB_NAME = "money-manager-offline";
const STORE = "queue";
const CHANGE_EVENT = "money-manager:offline-queue";

let memoryStore: Map<string, QueuedOperation> | null = null; // khi khong co IndexedDB

const openDb = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });

const withStore = async <T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDb();
  if (!db) throw new Error("no-idb");
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
};

const memory = () => (memoryStore ??= new Map());

const emitChange = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
};

let counter = 0;
const nextSeq = () => Date.now() * 1000 + (counter++ % 1000);

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export const offlineQueue = {
  async add(op: Omit<QueuedOperation, "id" | "createdAt" | "seq" | "attempts" | "status"> & { id?: string }) {
    const item: QueuedOperation = {
      ...op,
      id: op.id || newId(),
      createdAt: new Date().toISOString(),
      seq: nextSeq(),
      attempts: 0,
      status: "pending",
    };
    try {
      await withStore("readwrite", (s) => s.put(item));
    } catch {
      memory().set(item.id, item);
    }
    emitChange();
    return item;
  },

  async list(): Promise<QueuedOperation[]> {
    let items: QueuedOperation[];
    try {
      items = await withStore<QueuedOperation[]>("readonly", (s) => s.getAll());
    } catch {
      items = [...memory().values()];
    }
    return items.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  },

  async update(item: QueuedOperation) {
    try {
      await withStore("readwrite", (s) => s.put(item));
    } catch {
      memory().set(item.id, item);
    }
    emitChange();
  },

  async remove(id: string) {
    try {
      await withStore("readwrite", (s) => s.delete(id));
    } catch {
      memory().delete(id);
    }
    emitChange();
  },

  async clear() {
    try {
      await withStore("readwrite", (s) => s.clear());
    } catch {
      memory().clear();
    }
    emitChange();
  },

  onChange(handler: () => void) {
    if (typeof window === "undefined") return () => {};
    window.addEventListener(CHANGE_EVENT, handler);
    return () => window.removeEventListener(CHANGE_EVENT, handler);
  },
};

/** Loi mang (khong co phan hoi tu server) -> nen xep hang thay vi bao loi */
export const isNetworkError = (err: unknown) => {
  const e = err as { response?: unknown; code?: string; message?: string };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return !e?.response && (e?.code === "ERR_NETWORK" || e?.code === "ECONNABORTED" || /Network Error|timeout/i.test(e?.message || ""));
};
