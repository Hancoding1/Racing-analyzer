// 테스트: 영상 별도 창의 조작 검증, 데이터 전달과 닫기 동작을 확인한다.

const test = require("node:test"),
  assert = require("node:assert/strict");
const { installPlotWindows } = require("../electron/plot-windows.cjs");
test("video detached window validates controls, routes frames and closes independently", () => {
  const handlers = {},
    events = {},
    created = [];
  const main = {
    webContents: {
      mainFrame: {},
      send: (...v) => {
        main.sent = v;
      },
    },
    isDestroyed: () => false,
  };
  class Window {
    constructor() {
      this.webContents = {
        mainFrame: {},
        setWindowOpenHandler() {},
        on() {},
        send: (...v) => (this.sent = v),
      };
      created.push(this);
    }
    setMenu() {}
    loadFile(p) {
      this.file = p;
    }
    on() {}
    close() {
      this.closed = true;
    }
    focus() {}
    isFullScreen() {
      return !!this.full;
    }
    setFullScreen(v) {
      this.full = v;
    }
  }
  const close = installPlotWindows(
    {
      ipcMain: { handle: (k, v) => (handlers[k] = v), on: (k, v) => (events[k] = v) },
      BrowserWindow: Window,
    },
    () => main,
  );
  const owner = { sender: main.webContents, senderFrame: main.webContents.mainFrame };
  handlers["plot-open"](owner, -2);
  const w = created[0];
  assert(w.file.endsWith("video-window.html"));
  const child = { sender: w.webContents, senderFrame: w.webContents.mainFrame };
  events["plot-command"](child, { action: "frame" });
  assert.equal(main.sent[1].id, -2);
  events["plot-command"](child, { action: "video-control", control: "current", value: "23" });
  assert.deepEqual(main.sent[1], {
    id: -2,
    action: "video-control",
    control: "current",
    value: "23",
  });
  const previous = main.sent;
  events["plot-command"](child, { action: "video-control", control: "script", value: "23" });
  assert.equal(main.sent, previous);
  events["plot-frame"](owner, { id: -2, video: { panes: [] } });
  assert.equal(Array.isArray(w.sent[1].video.panes), true);
  events["plot-frame"](child, { id: -2, html: "untrusted" });
  assert.equal(Array.isArray(w.sent[1].video.panes), true);
  events["plot-command"](child, { action: "fullscreen" });
  assert(w.full);
  events["plot-command"](child, { action: "escape" });
  assert(!w.full);
  assert(!w.closed);
  events["plot-command"](child, { action: "escape" });
  assert(w.closed);
  close();
});
