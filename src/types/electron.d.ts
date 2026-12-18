import type { PosStoreData } from './pos';

export interface ElectronStorageInfo {
  dataDir: string;
  dbFilePath: string;
  platform: string;
}

export interface ElectronStoreBridge {
  isDesktop: boolean;
  platform: string;
  getStorageInfo: () => Promise<ElectronStorageInfo>;
  readStore: () => Promise<PosStoreData | null>;
  writeStore: (payload: PosStoreData) => Promise<{
    ok: boolean;
    savedAt: string;
    dataDir: string;
    dbFilePath: string;
  }>;
  ensureDailyBackup?: () => Promise<{ ok: boolean }>;
  chooseDataFolder: () => Promise<{
    cancelled: boolean;
    dataDir?: string;
    dbFilePath?: string;
    migratedData?: PosStoreData | null;
  }>;
  openDataFolder: () => Promise<{ ok: boolean; error: string | null }>;
}

export interface LocalFileSystemHandleWithPermission extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor: {
    mode?: 'read' | 'readwrite';
  }) => Promise<PermissionState>;
  requestPermission?: (descriptor: {
    mode?: 'read' | 'readwrite';
  }) => Promise<PermissionState>;
}

declare global {
  interface Window {
    electronStore?: ElectronStoreBridge;
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: 'desktop' | 'documents' | 'downloads';
    }) => Promise<LocalFileSystemHandleWithPermission>;
  }
}
