const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("plotView", {
  command: (p) => ipcRenderer.send("plot-command", p),
  onFrame: (cb) => ipcRenderer.on("plot-image", (_e, p) => cb(p)),
});
