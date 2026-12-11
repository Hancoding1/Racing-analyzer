// 메인

const { app, BrowserWindow, Menu, session, dialog, ipcMain } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const devMode = !app.isPackaged && process.argv.includes("--dev");
const profileArg = process.argv.find((a) => a.startsWith("--test-profile="));
if (profileArg && !app.isPackaged) app.setPath("userData", path.resolve(profileArg.slice(15)));
let window;
const folderSync = require("./folder-sync.cjs").installFolderSync(
  { ipcMain, dialog, app },
  () => window,
);
require("./analysis-files.cjs").installAnalysisIPC(ipcMain, () => window, folderSync.record);
const closePlots = require("./plot-windows.cjs").installPlotWindows(
  { ipcMain, BrowserWindow },
  () => window,
);
function createWindow() {
  window = new BrowserWindow({
    show: !profileArg,
    width: 1440,
    height: 1000,
    minWidth: 820,
    minHeight: 620,
    title: "LD Telemetry Viewer",
    backgroundColor: "#10151e",
    icon: path.join(__dirname, "../src/icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  window.on("closed", closePlots);
  window.webContents.on("did-start-loading", closePlots);
  window.loadFile(path.join(__dirname, "../src/index.html"));
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: "파일", submenu: [{ label: "종료", role: "quit" }] },
      {
        label: "보기",
        submenu: [
          { label: "새로고침", role: "reload" },
          { label: "확대", role: "zoomIn" },
          { label: "축소", role: "zoomOut" },
          { label: "기본 배율", role: "resetZoom" },
          { label: "전체 화면", role: "togglefullscreen" },
          ...(!app.isPackaged
            ? [{ type: "separator" }, { label: "개발자 도구", role: "toggleDevTools" }]
            : []),
        ],
      },
      {
        label: "도움말",
        submenu: [
          {
            label: "프로그램 정보",
            click: () =>
              dialog.showMessageBox(window, {
                type: "info",
                title: "LD Telemetry Viewer",
                message: `LD Telemetry Viewer ${app.getVersion()}`,
                detail:
                  "MoTeC LD 파일의 변수와 데이터를 확인하는 오프라인 앱입니다.\n기능 추가: 제공된 소스 폴더의 개발가이드.txt를 참고하세요.\n라이선스: GPL-3.0-or-later\n실제 장비별 LD 호환성은 별도 검증이 필요합니다.",
              }),
          },
        ],
      },
    ]),
  );
  if (devMode) {
    let timer;
    fs.watch(path.join(__dirname, "../src"), { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!window.isDestroyed()) window.webContents.reloadIgnoringCache();
      }, 250);
    }).unref();
  }
}
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (details, callback) =>
      callback({
        cancel: !details.url.startsWith(
          "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer",
        ),
      }),
  );
  createWindow();
});
app.on("window-all-closed", () => app.quit());
