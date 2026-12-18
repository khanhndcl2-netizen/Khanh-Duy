import type { LocalFileSystemHandleWithPermission } from '../types/electron';
import type { PosStoreData } from '../types/pos';
import {
  DAILY_BACKUP_DIR_NAME,
  DAILY_BACKUP_RETENTION_COUNT,
  getDailyBackupFilename,
  getVietnamDateIso,
  selectBackupsToPrune,
} from './dailyBackup';

const IDB_NAME = 'laman-pos-fs-handles';
const IDB_STORE = 'handles';
const DIR_HANDLE_KEY = 'data-directory';
const DB_FILENAME = 'pos-database.json';

export type StorageMode =
  | 'electron-disk'
  | 'browser-folder'
  | 'local-server'
  | 'browser-cache';

export interface StorageStatus {
  mode: StorageMode;
  pathLabel: string;
  folderName: string | null;
  needsFolderPermission: boolean;
  canChooseFolder: boolean;
  canOpenFolder: boolean;
  lastSavedAt: string | null;
  platform: string;
}

export function isElectronDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronStore?.isDesktop);
}

export function supportsBrowserDirectorySync(): boolean {
  return (
    typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
  );
}

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getSavedDirectoryHandle(): Promise<LocalFileSystemHandleWithPermission | null> {
  try {
    const db = await openHandlesDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(DIR_HANDLE_KEY);
      req.onsuccess = () =>
        resolve((req.result as LocalFileSystemHandleWithPermission | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveDirectoryHandle(
  handle: LocalFileSystemHandleWithPermission
): Promise<void> {
  const db = await openHandlesDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(handle, DIR_HANDLE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearSavedDirectoryHandle(): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.delete(DIR_HANDLE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore cleanup errors
  }
}

export async function verifyHandlePermission(
  handle: LocalFileSystemHandleWithPermission,
  askPermission: boolean
): Promise<PermissionState> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return 'granted';
      if (askPermission && typeof handle.requestPermission === 'function') {
        return await handle.requestPermission({ mode: 'readwrite' });
      }
      return state;
    }
    return 'granted';
  } catch {
    return 'denied';
  }
}

export async function readDatabaseFromDirectoryHandle(
  handle: LocalFileSystemHandleWithPermission
): Promise<PosStoreData | null> {
  try {
    const fileHandle = await handle.getFileHandle(DB_FILENAME, { create: false });
    const file = await fileHandle.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text) as PosStoreData;
    if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.orders)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function ensureDailyBackupInDirectoryHandle(
  handle: LocalFileSystemHandleWithPermission,
  now: Date = new Date()
): Promise<void> {
  try {
    const dbFileHandle = await handle.getFileHandle(DB_FILENAME, { create: false });
    const backupDir = await handle.getDirectoryHandle(DAILY_BACKUP_DIR_NAME, {
      create: true,
    });

    const todayIso = getVietnamDateIso(now);
    const backupFilename = getDailyBackupFilename(todayIso);

    let alreadyExists = false;
    try {
      await backupDir.getFileHandle(backupFilename, { create: false });
      alreadyExists = true;
    } catch {
      alreadyExists = false;
    }

    if (!alreadyExists) {
      const dbFile = await dbFileHandle.getFile();
      const dbContent = await dbFile.text();
      const targetHandle = await backupDir.getFileHandle(backupFilename, {
        create: true,
      });
      const backupWritable = await targetHandle.createWritable();
      await backupWritable.write(dbContent);
      await backupWritable.close();
    }

    const existingNames: string[] = [];
    const iterableDir = backupDir as unknown as {
      entries?: () => AsyncIterable<[string, FileSystemHandle]>;
    };
    if (typeof iterableDir.entries === 'function') {
      for await (const [name, entry] of iterableDir.entries()) {
        if (entry.kind === 'file') {
          existingNames.push(name);
        }
      }
    }

    const toDelete = selectBackupsToPrune(
      existingNames,
      DAILY_BACKUP_RETENTION_COUNT
    );
    for (const oldName of toDelete) {
      try {
        await backupDir.removeEntry(oldName);
      } catch (pruneErr) {
        console.error(
          `[backup] Không thể xóa bản sao lưu cũ "${oldName}" trong thư mục trình duyệt:`,
          pruneErr
        );
      }
    }
  } catch (err) {
    console.error('[backup] Lỗi sao lưu hằng ngày vào thư mục trình duyệt:', err);
  }
}

export async function writeDatabaseToDirectoryHandle(
  handle: LocalFileSystemHandleWithPermission,
  data: PosStoreData
): Promise<string> {
  const fileHandle = await handle.getFileHandle(DB_FILENAME, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(data, null, 2));
  await writable.close();
  await ensureDailyBackupInDirectoryHandle(handle);
  return new Date().toISOString();
}
