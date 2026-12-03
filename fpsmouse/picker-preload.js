const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hid', {
  pick: (id) => ipcRenderer.send('hid-pick', id),
});
