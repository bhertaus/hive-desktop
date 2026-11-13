const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hiveSettings', {
  platform: process.platform,
  load: () => ipcRenderer.invoke('load'),
  command: (c, a) => ipcRenderer.send('settings:command', c, a),
  onEditorDraftResult: cb => ipcRenderer.on('editorDraftResult', (e, result) => cb(result)),
  onState: cb => ipcRenderer.on('state', (e, s) => cb(s)),
  onSaveStatus: cb => ipcRenderer.on('saveStatus', (e, ok) => cb(!!ok)),
  quit: () => ipcRenderer.send('quit'),
  hotkey: () => ipcRenderer.invoke('hotkey'),
  wallpaperColors: () => ipcRenderer.invoke('wallpaperColors'),
  openDataFolder: () => ipcRenderer.invoke('openDataFolder'),
  exportData: () => ipcRenderer.invoke('exportData'),
  restoreData: () => ipcRenderer.invoke('restoreData'),
  importPreview: () => ipcRenderer.invoke('importPreview'),
  canUndoImport: () => ipcRenderer.invoke('canUndoImport'),
  openHiveFiles: () => ipcRenderer.invoke('openHiveFiles'),
  onImportReport: cb => ipcRenderer.on('importReport', (e, r) => cb(r)),
});
