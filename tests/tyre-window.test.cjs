// 테스트: 타이어 별도 창의 데이터 전달과 독립적인 닫기 동작을 확인한다.

const test = require("node:test"),
  assert = require("node:assert/strict");
const { installPlotWindows } = require("../electron/plot-windows.cjs");
test("tire detached window routes frames and Escape without closing main", () => {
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
  handlers["plot-open"](owner, -1);
  const w = created[0];
  assert(w.file.endsWith("tyre-window.html"));
  const child = { sender: w.webContents, senderFrame: w.webContents.mainFrame };
  events["plot-command"](child, { action: "frame" });
  assert.equal(main.sent[1].id, -1);
  events["plot-command"](child, { action: "tyre-select", control: "file", value: "23" });
  assert.deepEqual(main.sent[1], {
    id: -1,
    action: "tyre-select",
    control: "file",
    value: "23",
    checked: false,
    shiftKey: false,
    file: "",
  });
  const previous = main.sent;
  events["plot-command"](child, { action: "tyre-select", control: "script", value: "23" });
  assert.equal(main.sent, previous);
  events["plot-frame"](owner, { id: -1, html: "<section>setup</section>" });
  assert.equal(w.sent[1].html, "<section>setup</section>");
  events["plot-frame"](child, { id: -1, html: "untrusted" });
  assert.equal(w.sent[1].html, "<section>setup</section>");
  events["plot-command"](child, { action: "fullscreen" });
  assert(w.full);
  events["plot-command"](child, { action: "escape" });
  assert(!w.full);
  assert(!w.closed);
  events["plot-command"](child, { action: "escape" });
  assert(w.closed);
  close();
});
