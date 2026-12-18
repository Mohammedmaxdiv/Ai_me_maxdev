import { CacheManager } from '@wllama/wllama';

type StorageBackendList = NonNullable<ConstructorParameters<typeof CacheManager>[0]>;
type StorageBackend = StorageBackendList[number];
interface StorageFileHint {
  sha256: string;
}

const CACHE_DB_NAME = 'aethernet_model_cache_v1';
const CACHE_DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_CHUNKS = 'chunks';
const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks persisted as Blobs in IndexedDB

interface CachedFileRecord {
  key: string;
  size: number;
  chunkCount: number;
  chunkSize: number;
  updatedAt: number;
}

interface CachedChunkRecord {
  id: string;
  key: string;
  index: number;
  data: Blob;
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment'));
      return;
    }
    const req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunks = db.createObjectStore(STORE_CHUNKS, { keyPath: 'id' });
        chunks.createIndex('by_key', 'key', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open model cache IndexedDB'));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Chunked IndexedDB StorageBackend for @wllama/wllama CacheManager.
 * Works reliably inside Android WebView, sandboxed iframes, and desktop browsers
 * where OPFS FileSystemSyncAccessHandle is blocked or unsupported.
 */
export class IndexedDbModelStorageBackend implements StorageBackend {
  isSupported(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  canWriteAt(): boolean {
    return false;
  }

  async read(key: string): Promise<Blob | null> {
    const db = await openCacheDb();
    const tx = db.transaction([STORE_FILES, STORE_CHUNKS], 'readonly');
    const fileRec = await idbReq<CachedFileRecord | undefined>(tx.objectStore(STORE_FILES).get(key));
    if (!fileRec) {
      db.close();
      return null;
    }

    const blobs: Blob[] = [];
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    for (let i = 0; i < fileRec.chunkCount; i++) {
      const rec = await idbReq<CachedChunkRecord | undefined>(chunkStore.get(`${key}::${i}`));
      if (!rec?.data) {
        db.close();
        return null;
      }
      blobs.push(rec.data);
    }
    await txDone(tx);
    db.close();
    return new Blob(blobs, { type: 'application/octet-stream' });
  }

  async write(
    key: string,
    stream: ReadableStream<Uint8Array>,
    _hint?: StorageFileHint,
    offset: number = 0
  ): Promise<void> {
    if (offset > 0) {
      await this.delete(key);
    } else {
      await this.delete(key);
    }

    const reader = stream.getReader();
    let pending = new Uint8Array(0);
    let chunkIndex = 0;
    let totalSize = 0;

    const db = await openCacheDb();

    const flushChunk = async (bytes: Uint8Array) => {
      if (bytes.byteLength === 0) return;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer as ArrayBuffer], { type: 'application/octet-stream' });
      const tx = db.transaction(STORE_CHUNKS, 'readwrite');
      tx.objectStore(STORE_CHUNKS).put({
        id: `${key}::${chunkIndex}`,
        key,
        index: chunkIndex,
        data: blob,
      } satisfies CachedChunkRecord);
      await txDone(tx);
      chunkIndex++;
      totalSize += copy.byteLength;
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        const merged = new Uint8Array(pending.byteLength + value.byteLength);
        merged.set(pending, 0);
        merged.set(value, pending.byteLength);
        pending = merged;

        while (pending.byteLength >= CHUNK_SIZE) {
          await flushChunk(pending.subarray(0, CHUNK_SIZE));
          pending = pending.subarray(CHUNK_SIZE);
        }
      }

      if (pending.byteLength > 0 || chunkIndex === 0) {
        await flushChunk(pending);
      }

      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put({
        key,
        size: totalSize,
        chunkCount: chunkIndex,
        chunkSize: CHUNK_SIZE,
        updatedAt: Date.now(),
      } satisfies CachedFileRecord);
      await txDone(tx);
    } catch (err) {
      db.close();
      await this.delete(key).catch(() => {});
      throw err;
    }

    db.close();
  }

  async getSize(key: string): Promise<number> {
    const db = await openCacheDb();
    const tx = db.transaction(STORE_FILES, 'readonly');
    const rec = await idbReq<CachedFileRecord | undefined>(tx.objectStore(STORE_FILES).get(key));
    await txDone(tx);
    db.close();
    return rec ? rec.size : -1;
  }

  async list(): Promise<Array<{ key: string; size: number }>> {
    const db = await openCacheDb();
    const tx = db.transaction(STORE_FILES, 'readonly');
    const all = await idbReq<CachedFileRecord[]>(tx.objectStore(STORE_FILES).getAll());
    await txDone(tx);
    db.close();
    return (all || []).map((r) => ({ key: r.key, size: r.size }));
  }

  async delete(key: string): Promise<void> {
    const db = await openCacheDb();
    const tx = db.transaction([STORE_FILES, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_FILES).delete(key);
    const chunkIndex = tx.objectStore(STORE_CHUNKS).index('by_key');
    const keys = await idbReq<IDBValidKey[]>(chunkIndex.getAllKeys(key));
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    for (const k of keys) {
      chunkStore.delete(k);
    }
    await txDone(tx);
    db.close();
  }
}

function createNativeOpfsBackend(): StorageBackend | null {
  try {
    if (
      typeof navigator !== 'undefined' &&
      'storage' in navigator &&
      Boolean(navigator.storage?.getDirectory)
    ) {
      const defaultManager = new CacheManager() as unknown as { sb?: StorageBackend };
      return defaultManager.sb ?? null;
    }
  } catch {
    // Ignore when OPFS is unsupported (e.g. Node/SSR/sandboxed WebView)
  }
  return null;
}

/**
 * Smart storage backend that tries OPFS when genuinely writable and transparently
 * falls back to chunked IndexedDB whenever OPFS is unavailable or blocked (e.g. Android WebView / iframes).
 */
export class SmartModelStorageBackend implements StorageBackend {
  private opfs: StorageBackend | null = createNativeOpfsBackend();
  private idb = new IndexedDbModelStorageBackend();
  private opfsDisabled = false;
  private probePromise: Promise<boolean> | null = null;

  isSupported(): boolean {
    return Boolean(this.opfs?.isSupported()) || this.idb.isSupported();
  }

  private async canUseOpfs(): Promise<boolean> {
    if (this.opfsDisabled || !this.opfs?.isSupported()) return false;
    if (!this.probePromise) {
      this.probePromise = (async () => {
        try {
          if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') {
            this.opfsDisabled = true;
            return false;
          }
          const root = await navigator.storage.getDirectory();
          const dir = await root.getDirectoryHandle('cache', { create: true });

          // @wllama/wllama OPFSBackend writes inside a Worker via FileSystemFileHandle.createSyncAccessHandle().
          // Verify that createSyncAccessHandle works inside a Worker before trusting OPFS.
          const hasWorkerSyncAccess = await new Promise<boolean>((resolve) => {
            const probeCode = `
              onmessage = async () => {
                let handle;
                try {
                  const r = await navigator.storage.getDirectory();
                  const d = await r.getDirectoryHandle('cache', { create: true });
                  const f = await d.getFileHandle('__aethernet_probe__', { create: true });
                  if (typeof f.createSyncAccessHandle !== 'function') {
                    postMessage({ ok: false });
                    return;
                  }
                  handle = await f.createSyncAccessHandle();
                  handle.truncate(0);
                  handle.write(new Uint8Array([1]), { at: 0 });
                  handle.flush();
                  handle.close();
                  postMessage({ ok: true });
                } catch (e) {
                  try { handle?.close(); } catch {}
                  postMessage({ ok: false });
                }
              };
            `;
            let worker: Worker | null = null;
            let blobUrl = '';
            const timer = setTimeout(() => {
              try { worker?.terminate(); } catch {}
              if (blobUrl) URL.revokeObjectURL(blobUrl);
              resolve(false);
            }, 2500);
            try {
              blobUrl = URL.createObjectURL(new Blob([probeCode], { type: 'text/javascript' }));
              worker = new Worker(blobUrl);
              worker.onmessage = (evt) => {
                clearTimeout(timer);
                worker?.terminate();
                URL.revokeObjectURL(blobUrl);
                resolve(Boolean(evt.data?.ok));
              };
              worker.onerror = () => {
                clearTimeout(timer);
                worker?.terminate();
                URL.revokeObjectURL(blobUrl);
                resolve(false);
              };
              worker.postMessage('probe');
            } catch {
              clearTimeout(timer);
              try { worker?.terminate(); } catch {}
              if (blobUrl) URL.revokeObjectURL(blobUrl);
              resolve(false);
            }
          });

          await dir.removeEntry('__aethernet_probe__').catch(() => {});
          if (!hasWorkerSyncAccess) {
            this.opfsDisabled = true;
            return false;
          }
          return true;
        } catch {
          this.opfsDisabled = true;
          return false;
        }
      })();
    }
    return this.probePromise;
  }

  canWriteAt(): boolean {
    // Only advertise random-access writeAt if OPFS hasn't failed
    return !this.opfsDisabled && Boolean(this.opfs?.isSupported());
  }

  async read(key: string): Promise<Blob | null> {
    if (this.opfs && (await this.canUseOpfs())) {
      try {
        const res = await this.opfs.read(key);
        if (res) return res;
      } catch {
        this.opfsDisabled = true;
      }
    }
    if (this.idb.isSupported()) {
      return this.idb.read(key);
    }
    return null;
  }

  async write(
    key: string,
    stream: ReadableStream<Uint8Array>,
    hint?: StorageFileHint,
    offset: number = 0
  ): Promise<void> {
    if (this.opfs && (await this.canUseOpfs())) {
      const [s1, s2] = stream.tee();
      try {
        await this.opfs.write(key, s1, hint, offset);
        await s2.cancel().catch(() => {});
        return;
      } catch {
        this.opfsDisabled = true;
        if (this.idb.isSupported()) {
          await this.idb.write(key, s2, hint, 0);
          return;
        }
        await s2.cancel().catch(() => {});
      }
    }
    if (this.idb.isSupported()) {
      await this.idb.write(key, stream, hint, 0);
      return;
    }
    throw new Error('No writable storage backend (OPFS or IndexedDB) available');
  }

  async getSize(key: string): Promise<number> {
    if (this.opfs && (await this.canUseOpfs())) {
      try {
        const size = await this.opfs.getSize(key);
        if (size >= 0) return size;
      } catch {
        this.opfsDisabled = true;
      }
    }
    if (this.idb.isSupported()) {
      return this.idb.getSize(key);
    }
    return -1;
  }

  async list(): Promise<Array<{ key: string; size: number }>> {
    const map = new Map<string, number>();
    if (this.opfs && (await this.canUseOpfs())) {
      try {
        for (const item of await this.opfs.list()) {
          map.set(item.key, item.size);
        }
      } catch {
        this.opfsDisabled = true;
      }
    }
    if (this.idb.isSupported()) {
      for (const item of await this.idb.list()) {
        if (!map.has(item.key)) map.set(item.key, item.size);
      }
    }
    return Array.from(map.entries()).map(([key, size]) => ({ key, size }));
  }

  async delete(key: string): Promise<void> {
    if (this.opfs && (await this.canUseOpfs())) {
      await this.opfs.delete(key).catch(() => {});
    }
    if (this.idb.isSupported()) {
      await this.idb.delete(key).catch(() => {});
    }
  }
}

export const smartModelStorageBackend = new SmartModelStorageBackend();
