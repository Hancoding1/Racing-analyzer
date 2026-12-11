// 그래프, 타이어, 영상의 별도 창을 만들고 메인 창과 상태를 주고받는다.

const path = require("node:path");
function installPlotWindows({ ipcMain, BrowserWindow }, getMain) {
  const windows = new Map();
  const mainEvent = (e) => {
    const m = getMain();
    return (
      m &&
      !m.isDestroyed() &&
      e.sender === m.webContents &&
      e.senderFrame === m.webContents.mainFrame
    );
  };
  ipcMain.handle("plot-open", (e, id) => {
    if (!mainEvent(e) || !Number.isSafeInteger(id)) throw Error("Invalid plot");
    if (windows.has(id)) {
      windows.get(id).focus();
      return;
    }
    const w = new BrowserWindow({
      width: 1100,
      height: 750,
      minWidth: 450,
      minHeight: 300,
      title: "LD 그래프",
      backgroundColor: "#10151e",
      webPreferences: {
        preload: path.join(__dirname, "plot-preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    windows.set(id, w);
    w.setMenu(null);
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (ev) => ev.preventDefault());
    w.loadFile(
      path.join(
        __dirname,
        id === -2 ? "video-window.html" : id === -1 ? "tyre-window.html" : "plot-window.html",
      ),
    );
    if (id === -2) getMain()?.webContents.setBackgroundThrottling?.(false);
    w.on("closed", () => {
      windows.delete(id);
      if (id === -2) {
        getMain()?.webContents.setBackgroundThrottling?.(true);
        getMain()?.webContents.send("plot-request", { id: -2, action: "closed" });
      }
    });
  });
  ipcMain.on("plot-command", (e, p) => {
    const entry = [...windows].find(
      ([, w]) => w.webContents === e.sender && e.senderFrame === w.webContents.mainFrame,
    );
    if (!entry) return;
    const [id, w] = entry;
    if (p?.action === "escape") {
      if (w.isFullScreen()) w.setFullScreen(false);
      else w.close();
      return;
    }
    if (p?.action === "fullscreen") {
      w.setFullScreen(!w.isFullScreen());
      return;
    }
    if (p?.action === "video-control") {
      if (
        id !== -2 ||
        ![
          "current",
          "compare",
          "sync",
          "seek",
          "speed",
          "stop",
          "volume0",
          "volume1",
          "mute0",
          "mute1",
        ].includes(p.control) ||
        typeof p.value !== "string" ||
        p.value.length > 256
      )
        return;
      getMain()?.webContents.send("plot-request", {
        id,
        action: "video-control",
        control: p.control,
        value: p.value,
      });
      return;
    }
    if (p?.action === "tyre-select") {
      if (
        id !== -1 ||
        ![
          "lap",
          "file",
          "lap-check",
          "all",
          "none",
          "band-low",
          "band-high",
          "light-low",
          "light-high",
          "axis",
          "gpsCourse",
          "sectionFrom",
          "sectionTo",
          "wholeLap",
          "sensor-FL",
          "sensor-FR",
          "sensor-RL",
          "sensor-RR",
          "color-low",
          "color-high",
          "mirror-FL",
          "mirror-FR",
          "mirror-RL",
          "mirror-RR",
          "section",
          "seek",
          "speed",
          "stop",
          "graph-FL",
          "graph-FR",
          "graph-RL",
          "graph-RR",
        ].includes(p.control) ||
        typeof p.value !== "string" ||
        p.value.length > 256
      )
        return;
      getMain()?.webContents.send("plot-request", {
        id,
        action: "tyre-select",
        control: p.control,
        value: p.value,
        checked: p.checked === true,
        shiftKey: p.shiftKey === true,
        file: typeof p.file === "string" ? p.file.slice(0, 256) : "",
      });
      return;
    }
    if (!["frame", "in", "out", "reset", "play"].includes(p?.action)) return;
    getMain()?.webContents.send("plot-request", {
      id,
      action: p.action,
      width: Math.min(2400, Math.max(400, Number(p.width) || 1000)),
      height: Math.min(1600, Math.max(200, Number(p.height) || 650)),
    });
  });
  ipcMain.on("plot-frame", (e, p) => {
    if (!mainEvent(e)) return;
    const w = windows.get(p?.id);
    if (!w) return;
    if (p.closed) {
      w.close();
      return;
    }
    if (p.id === -2 && p.video && JSON.stringify(p).length < 12 * 1024 * 1024) {
      w.webContents.send("plot-image", p);
      return;
    }
    if (p.id === -1 && typeof p.html === "string" && p.html.length < 8 * 1024 * 1024) {
      w.webContents.send("plot-image", p);
      return;
    }
    if (
      typeof p.image === "string" &&
      p.image.startsWith("data:image/png;base64,") &&
      p.image.length < 32 * 1024 * 1024
    )
      w.webContents.send("plot-image", p);
  });
  const closeAll = () => {
    for (const w of windows.values()) w.close();
  };
  return closeAll;
}
module.exports = { installPlotWindows };
