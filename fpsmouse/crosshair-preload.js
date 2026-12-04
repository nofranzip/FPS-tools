const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', {
  onConfig: (fn) => ipcRenderer.on('cfg', (_e, cfg) => fn(cfg)),
});
