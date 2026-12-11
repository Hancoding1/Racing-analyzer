// 메인 화면에서 쓸 파일 접근 및 별도 창 기능을 제한된 통신 창구로 제공한다.

const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("ldAnalysisFiles", {
  open: (file) => ipcRenderer.invoke("analysis-open", webUtils.getPathForFile(file)),
  openPath: (path) => ipcRenderer.invoke("analysis-open", path),
  read: (path, hash) => ipcRenderer.invoke("analysis-read", path, hash),
  video: (hash) => ipcRenderer.invoke("video-resolve", hash),
  rtk: (token) => ipcRenderer.invoke("analysis-rtk", token),
  save: (token, record) => ipcRenderer.invoke("analysis-save", token, record),
});

contextBridge.exposeInMainWorld("ldPlotWindows", {
  open: (id) => ipcRenderer.invoke("plot-open", id),
  onRequest: (cb) => ipcRenderer.on("plot-request", (_e, p) => cb(p)),
  frame: (p) => ipcRenderer.send("plot-frame", p),
});
