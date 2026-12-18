const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronStore', {
  isDesktop: true,
  platform: process.platform,
  getStorageInfo: () => ipcRenderer.invoke('pos:get-storage-info'),
  readStore: () => ipcRenderer.invoke('pos:read-store'),
  writeStore: (payload) => ipcRenderer.invoke('pos:write-store', payload),
  ensureDailyBackup: () => ipcRenderer.invoke('pos:ensure-daily-backup'),
  chooseDataFolder: () => ipcRenderer.invoke('pos:choose-data-folder'),
  openDataFolder: () => ipcRenderer.invoke('pos:open-data-folder'),
});
