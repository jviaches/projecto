const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('projecto', {
  call: (method, ...args) => ipcRenderer.invoke('api', method, args),
  pickFiles: (opts) => ipcRenderer.invoke('sys:pickFiles', opts),
  openVersion: (versionId) => ipcRenderer.invoke('sys:openVersion', versionId),
  saveVersionAs: (versionId) => ipcRenderer.invoke('sys:saveVersionAs', versionId),
  saveEditedVersion: (payload) => ipcRenderer.invoke('sys:saveEditedVersion', payload),
  setFullScreen: (on) => ipcRenderer.invoke('sys:setFullScreen', !!on),
  openDataDir: () => ipcRenderer.invoke('sys:openDataDir'),
  pickFolder: (current) => ipcRenderer.invoke('sys:pickFolder', current),
  openFolder: (dir) => ipcRenderer.invoke('sys:openFolder', dir),
  openWebsite: (url) => ipcRenderer.invoke('sys:openWebsite', url),
  backup: () => ipcRenderer.invoke('sys:backup'),
  appInfo: () => ipcRenderer.invoke('sys:appInfo'),
  checkUpdate: () => ipcRenderer.invoke('sys:checkUpdate'),
  installUpdate: () => ipcRenderer.invoke('sys:installUpdate'),
  setAutoCheck: (on) => ipcRenderer.invoke('sys:setAutoCheck', !!on),
  onUpdateStatus: (cb) => {
    const handler = (_e, status) => cb(status);
    ipcRenderer.on('update-status', handler);
    return () => ipcRenderer.removeListener('update-status', handler);
  },
  saveCsv: (payload) => ipcRenderer.invoke('sys:saveCsv', payload),
  saveInvoicePdf: (invoiceId) => ipcRenderer.invoke('sys:saveInvoicePdf', invoiceId),
  savePdf: (payload) => ipcRenderer.invoke('sys:savePdf', payload),
  // Electron no longer exposes File.path; this resolves the disk path of a dropped file.
  pathForFile: (file) => webUtils.getPathForFile(file),
  onOpenedFileChanged: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('opened-file-changed', handler);
    return () => ipcRenderer.removeListener('opened-file-changed', handler);
  },
});
