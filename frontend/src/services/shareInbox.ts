const DB_NAME = 'kharchos_share_inbox';
const DB_VERSION = 1;
const STORE_NAME = 'pending_shares';
const LATEST_KEY = 'latest';

export interface SharedInboxPayload {
  title: string;
  text: string;
  url: string;
  fileName?: string;
  fileType?: string;
  fileBlob?: Blob;
  receivedAt: string;
}

function openInboxDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open share inbox DB'));
  });
}

export async function saveSharedPayload(payload: SharedInboxPayload): Promise<void> {
  const db = await openInboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(payload, LATEST_KEY);
      req.onerror = () => reject(req.error ?? new Error('Failed to store shared payload'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Share inbox transaction failed'));
    });
  } finally {
    db.close();
  }
}

export async function peekSharedPayload(): Promise<SharedInboxPayload | null> {
  try {
    const db = await openInboxDb();
    try {
      return await new Promise<SharedInboxPayload | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(LATEST_KEY);
        req.onsuccess = () => resolve((req.result as SharedInboxPayload | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Failed to read shared payload'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function consumeSharedPayload(): Promise<SharedInboxPayload | null> {
  try {
    const db = await openInboxDb();
    try {
      return await new Promise<SharedInboxPayload | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(LATEST_KEY);
        let found: SharedInboxPayload | null = null;
        getReq.onsuccess = () => {
          found = (getReq.result as SharedInboxPayload | undefined) ?? null;
          if (found) {
            store.delete(LATEST_KEY);
          }
        };
        getReq.onerror = () => reject(getReq.error ?? new Error('Failed to consume shared payload'));
        tx.oncomplete = () => resolve(found);
        tx.onerror = () => reject(tx.error ?? new Error('Share inbox consume failed'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}
