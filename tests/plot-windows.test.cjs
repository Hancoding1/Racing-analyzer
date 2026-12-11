// 테스트: 분리한 그래프 창의 통신 대상 제한과 Esc 동작을 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { installPlotWindows } = require("../electron/plot-windows.cjs");
test("separate plot windows restrict senders, route frames and Esc exits fullscreen before closing", () => {
  const handlers = {},
    wc = { mainFrame: {}, send: (...x) => sent.push(x) },
    sent = [];
  const main = { webContents: wc, isDestroyed: () => false };
  let child;
  class Window {
    constructor() {
      child = this;
      this.webContents = {
        mainFrame: {},
        setWindowOpenHandler() {},
        on() {},
        send: (...x) => sent.push(x),
      };
      this.events = {};
    }
    setMenu() {}
    loadFile() {}
    on(k, fn) {
      this.events[k] = fn;
    }
    focus() {}
    isFullScreen() {
      return !!this.full;
    }
    setFullScreen(v) {
      this.full = v;
    }
    close() {
      this.closed = true;
      this.events.closed?.();
    }
  }
  installPlotWindows(
    {
      ipcMain: { handle: (k, f) => (handlers[k] = f), on: (k, f) => (handlers[k] = f) },
      BrowserWindow: Window,
    },
    () => main,
  );
  assert.throws(() => handlers["plot-open"]({ sender: {} }, 1));
  handlers["plot-open"]({ sender: wc, senderFrame: wc.mainFrame }, 1);
  const e = { sender: child.webContents, senderFrame: child.webContents.mainFrame };
  handlers["plot-command"](e, { action: "frame", width: 900, height: 600 });
  assert.equal(sent[0][0], "plot-request");
  handlers["plot-command"](e, { action: "fullscreen" });
  handlers["plot-command"](e, { action: "escape" });
  assert.equal(child.full, false);
  assert(!child.closed);
  handlers["plot-command"](e, { action: "escape" });
  assert(child.closed);
});
