// 창 분리해도 분리한창에서 데이터 만져도 명령 전달되게

const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("plotView", {
  command: (p) => ipcRenderer.send("plot-command", p),
  onFrame: (cb) => ipcRenderer.on("plot-image", (_e, p) => cb(p)),
});
