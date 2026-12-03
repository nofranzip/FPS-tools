const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('winmouse', {
  get: () => ipcRenderer.invoke('winmouse-get'),
  set: (s) => ipcRenderer.invoke('winmouse-set', s),
});
