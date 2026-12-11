// 폴더 선택하고 자동 싱크 실행, 결과 저장하고 다시 불러오기

const fs = require("node:fs/promises");
const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { resolveDrivePath } = require("./drive-path.cjs");
const { atomicJSON, expandRecord } = require("./sync-engine.cjs");

function installFolderSync({ ipcMain, dialog, app }, getWindow) {
  let selected = "",
    worker = null,
    registry = null;
  const registryPath = () => path.join(app.getPath("userData"), "sync-folders.json");
  const check = (event) => {
    const w = getWindow();
    if (!w || event.sender !== w.webContents || event.senderFrame !== w.webContents.mainFrame)
      throw Error("Invalid sender");
    return w;
  };
  async function loadRegistry() {
    if (!registry) {
      try {
        registry = JSON.parse(await fs.readFile(registryPath(), "utf8"));
      } catch {
        registry = { version: 1, folders: [], records: [] };
      }
    }
    return registry;
  }
  ipcMain.handle("sync-folder-state", async (event) => {
    check(event);
    const r = await loadRegistry();
    return { folder: selected || r.folders.at(-1) || "", running: !!worker };
  });
  ipcMain.handle("sync-folder-choose", async (event) => {
    const w = check(event);
    if (worker) throw Error("동기화가 진행 중입니다.");
    const r = await dialog.showOpenDialog(w, {
      title: "LD · 영상 · RTK가 있는 날짜 폴더 선택",
      properties: ["openDirectory"],
    });
    if (r.canceled) return null;
    selected = r.filePaths[0];
    return selected;
  });
  ipcMain.handle("sync-folder-cancel", (event) => {
    check(event);
    if (worker) {
      worker.terminate();
      worker = null;
    }
    return true;
  });
  ipcMain.handle("sync-folder-run", async (event) => {
    const w = check(event);
    if (worker) throw Error("이미 동기화가 진행 중입니다.");
    const r = await loadRegistry();
    const root = selected || r.folders.at(-1);
    if (!root) throw Error("폴더를 먼저 선택하세요.");
    const job = new Worker(path.join(__dirname, "sync-worker.cjs"), { workerData: { root } });
    worker = job;
    return new Promise((resolve, reject) => {
      let finished = false;
      job.on("message", async (msg) => {
        if (msg.progress && !w.isDestroyed())
          w.webContents.send("sync-folder-progress", msg.progress);
        if (msg.error) {
          finished = true;
          worker = null;
          reject(Error(msg.error));
        }
        if (msg.report) {
          finished = true;
          worker = null;
          try {
            r.folders = [...new Set([...r.folders, root])];
            for (const item of msg.report.records.filter((i) => i.hash && i.syncPath)) {
              r.records = r.records.filter((old) => old.hash !== item.hash);
              r.records.push({ hash: item.hash, path: item.syncPath });
            }
            await atomicJSON(registryPath(), r);
            resolve(msg.report);
          } catch (e) {
            reject(e);
          }
        }
      });
      job.on("error", (e) => {
        finished = true;
        worker = null;
        reject(e);
      });
      job.on("exit", () => {
        if (worker === job) worker = null;
        if (!finished) reject(Error("동기화가 중지되었습니다. 이미 저장된 결과는 유지됩니다."));
      });
    });
  });
  app.on("before-quit", () => worker?.terminate());
  async function record(hash, filename) {
    const r = await loadRegistry(),
      candidates = [];
    if (filename) candidates.push(filename.replace(/\.ld$/i, ".sync.json"));
    candidates.push(...r.records.filter((x) => x.hash === hash).map((x) => x.path));
    for (const candidate of [...new Set(candidates)])
      try {
        const actual = await resolveDrivePath(candidate);
        if ((await fs.stat(actual)).size > 16 * 1024 ** 2) continue;
        const value = JSON.parse(await fs.readFile(actual, "utf8"));
        if (
          value.kind === "ld-video-sync" &&
          value.version === 1 &&
          value.ldHash === hash &&
          Array.isArray(value.clips)
        )
          return expandRecord(value, path.dirname(actual));
      } catch {}
    return null;
  }
  return { record };
}
module.exports = { installFolderSync };
