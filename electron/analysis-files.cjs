// 설치판에서 LD와 분석 설정을 읽고 저장, 파일 해시와 요청한 창도 확인

const fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { resolveDrivePath } = require("./drive-path.cjs");
function installAnalysisIPC(ipcMain, getWindow, savedSync = async () => null) {
  const files = new Map(),
    queues = new Map();
  function check(event) {
    const w = getWindow();
    if (!w || event.sender !== w.webContents || event.senderFrame !== w.webContents.mainFrame)
      throw Error("Invalid sender");
  }
  ipcMain.handle("analysis-open", async (event, filename) => {
    check(event);
    if (
      typeof filename !== "string" ||
      !path.isAbsolute(filename) ||
      path.extname(filename).toLowerCase() !== ".ld"
    )
      throw Error("Invalid LD path");
    filename = await resolveDrivePath(filename);
    const data = await fs.readFile(filename),
      hash = crypto.createHash("sha256").update(data).digest("hex"),
      token = crypto.randomUUID(),
      sidecar = filename.replace(/\.ld$/i, ".analysis.json");
    files.set(token, { hash, sidecar, filename });
    let record = null,
      warning = "";
    try {
      const stat = await fs.stat(sidecar);
      if (stat.size > 32 * 1024 * 1024) throw Error("설정 파일 크기 초과");
      record = JSON.parse(await fs.readFile(sidecar, "utf8"));
      if (record.kind !== "ld-analysis" || record.version !== 1 || record.hash !== hash) {
        record = null;
        warning = "옆 설정 파일이 이 LD와 일치하지 않아 내부 설정을 사용합니다.";
      }
    } catch (e) {
      if (e.code !== "ENOENT") warning = "옆 설정 파일을 읽지 못했습니다. 내부 설정을 사용합니다.";
    }
    return { token, hash, record, warning, path: filename };
  });
  ipcMain.handle("analysis-read", async (event, filename, expectedHash) => {
    check(event);
    if (
      typeof filename !== "string" ||
      !path.isAbsolute(filename) ||
      path.extname(filename).toLowerCase() !== ".ld" ||
      !/^[a-f0-9]{64}$/.test(expectedHash || "")
    )
      throw Error("Invalid LD reference");
    filename = await resolveDrivePath(filename);
    const stat = await fs.stat(filename);
    if (stat.size > 512 * 1024 * 1024) throw Error("한 파일은 512 MB까지 열 수 있습니다.");
    const data = await fs.readFile(filename);
    const hash = crypto.createHash("sha256").update(data).digest("hex");
    if (hash !== expectedHash)
      throw Error("파일 내용이 등록 당시와 다릅니다. 원래 LD 파일을 다시 연결하세요.");
    const token = crypto.randomUUID();
    files.set(token, {
      hash,
      filename,
      sidecar: filename.replace(/\.ld$/i, ".analysis.json"),
    });
    return { data, token, path: filename };
  });
  ipcMain.handle("analysis-rtk", async (event, token) => {
    check(event);
    const file = files.get(token);
    if (!file) throw Error("Invalid LD reference");
    const verifiedRTK = (
      (await savedSync(file.hash, file.filename)) || require("../src/video-sync.json")[file.hash]
    )?.rtkSync;
    if (verifiedRTK?.path) {
      try {
        const rtkPath = await resolveDrivePath(verifiedRTK.path);
        const stat = await fs.stat(rtkPath);
        if (stat.isFile() && stat.size <= 128 * 1024 * 1024)
          return {
            path: rtkPath,
            name: path.basename(rtkPath),
            text: await fs.readFile(rtkPath, "utf8"),
          };
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    }
    const date = path.basename(file.filename).match(/^(2026\d{4})/);
    if (!date || date[1] < "20260801") return null;
    const day = date[1],
      iso = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
    let dir = path.dirname(file.filename);
    const roots = [dir];
    for (let i = 0; i < 5; i++) {
      if (path.basename(dir) === day || path.basename(dir) === iso) {
        roots.push(dir);
        break;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    const candidates = [];
    for (const root of [...new Set(roots)])
      for (const sub of ["", "gps", iso, path.join("gps", iso)]) {
        const candidate = path.join(root, sub, `drive_${iso}.csv`);
        try {
          const stat = await fs.stat(candidate);
          if (stat.isFile() && stat.size <= 128 * 1024 * 1024) candidates.push(candidate);
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
      }
    const candidate = [...new Set(candidates)][0];
    if (!candidate) return null;
    return {
      path: candidate,
      name: path.basename(candidate),
      text: await fs.readFile(candidate, "utf8"),
    };
  });
  ipcMain.handle("video-resolve", async (event, hash) => {
    check(event);
    if (!/^[a-f0-9]{64}$/.test(hash || "")) throw Error("Invalid LD hash");
    const filename = [...files.values()].find((f) => f.hash === hash)?.filename;
    const record = (await savedSync(hash, filename)) || require("../src/video-sync.json")[hash];
    if (!record) return null;
    const clips = [];
    for (const c of record.clips) {
      try {
        const clipPath = await resolveDrivePath(c.path);
        clips.push({
          ...c,
          path: clipPath,
          url: require("node:url").pathToFileURL(clipPath).href,
        });
      } catch {}
    }
    let rtkSync = record.rtkSync;
    if (rtkSync?.path) {
      try {
        rtkSync = { ...rtkSync, path: await resolveDrivePath(rtkSync.path) };
      } catch {}
    }
    return { ...record, rtkSync, clips, missing: record.clips.length - clips.length };
  });
  ipcMain.handle("analysis-save", async (event, token, record) => {
    check(event);
    const file = files.get(token);
    if (
      !file ||
      record?.kind !== "ld-analysis" ||
      record.version !== 1 ||
      record.hash !== file.hash
    )
      throw Error("Invalid analysis record");
    const text = JSON.stringify(record, null, 2);
    if (Buffer.byteLength(text) > 32 * 1024 * 1024) throw Error("설정 크기 초과");
    const write = async () => {
      try {
        const old = JSON.parse(await fs.readFile(file.sidecar, "utf8"));
        if (old.kind !== "ld-analysis" || old.hash !== file.hash)
          throw Error("기존 설정 파일이 다른 LD의 파일이어서 덮어쓰지 않았습니다.");
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      const temp = file.sidecar + "." + crypto.randomUUID() + ".tmp";
      try {
        await fs.writeFile(temp, text, { flag: "wx" });
        await fs.rename(temp, file.sidecar);
      } catch (e) {
        await fs.unlink(temp).catch(() => {});
        throw e;
      }
      return true;
    };
    const task = (queues.get(token) || Promise.resolve()).catch(() => {}).then(write);
    queues.set(token, task);
    return task;
  });
}
module.exports = { installAnalysisIPC };
