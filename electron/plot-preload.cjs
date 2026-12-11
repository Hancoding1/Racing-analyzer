// 분리한 창이 메인 창에 명령을 보내고 화면 데이터를 받도록 연결한다.

const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("plotView", {
  command: (p) => ipcRenderer.send("plot-command", p),
  onFrame: (cb) => ipcRenderer.on("plot-image", (_e, p) => cb(p)),
});
