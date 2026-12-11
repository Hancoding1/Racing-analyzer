// 메인 화면에서 쓸 파일 접근 및 별도 창 기능

const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("ldFolderSync", {
  choose: () => ipcRenderer.invoke("sync-folder-choose"),
  state: () => ipcRenderer.invoke("sync-folder-state"),
  run: () => ipcRenderer.invoke("sync-folder-run"),
  cancel: () => ipcRenderer.invoke("sync-folder-cancel"),
  progress: (cb) => {
    const handler = (_event, value) => cb(value);
    ipcRenderer.on("sync-folder-progress", handler);
    return () => ipcRenderer.removeListener("sync-folder-progress", handler);
  },
});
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
