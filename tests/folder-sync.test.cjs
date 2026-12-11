// 폴더 싱크, 애매한 매칭 제외하고 저장되는지 확인

const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const engine = require("../electron/sync-engine.cjs");
test("signal matching recovers an offset but rejects repetitive and flat traces", () => {
  const signal = [],
    reference = [];
  const value = (t) =>
    Math.sin(t * 0.17 + t * t * 0.0007) + 0.5 * Math.sin(t * 0.037 + t * t * 0.0023);
  for (let t = 0; t < 400; t += 0.1) reference.push([t, value(t)]);
  for (let t = 0; t < 320; t++) signal.push([t, value(t + 23)]);
  const match = engine.fitSignal(signal, reference, 0, -40, 40);
  assert.ok(match.accepted);
  assert.ok(Math.abs(match.shift - 23) < 0.11);
  const periodic = signal.map((p) => [p[0], Math.sin((p[0] * Math.PI) / 10)]);
  const repeated = reference.map((p) => [p[0], Math.sin((p[0] * Math.PI) / 10)]);
  assert.equal(engine.fitSignal(periodic, repeated, 0, -40, 40).accepted, false);
  assert.equal(
    engine.fitSignal(
      signal.map((p) => [p[0], 1]),
      reference,
      0,
      -40,
      40,
    ).accepted,
    false,
  );
});
test("portable sync records survive moving the entire session folder", () => {
  const old = path.resolve("original"),
    next = path.resolve("moved");
  const record = {
    ldPath: path.join(old, "a.ld"),
    clips: [{ path: path.join(old, "video", "a.mp4"), ldOffset: 394.593 }],
    rtkSync: { path: path.join(old, "gps", "a.csv"), segments: [{ base: 123 }] },
  };
  const portable = engine.portable(record, old),
    restored = engine.expandRecord(portable, next);
  assert.equal(restored.clips[0].path, path.join(next, "video", "a.mp4"));
  assert.equal(restored.clips[0].ldOffset, 394.593);
  assert.equal(restored.rtkSync.path, path.join(next, "gps", "a.csv"));
});
test("folder scan saves and reuses results, leaves setup unchanged, refuses unrelated sync files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "racing-sync-test-"));
  try {
    const ld = path.join(root, "20260101-test.ld"),
      side = ld.replace(".ld", ".analysis.json"),
      sync = ld.replace(".ld", ".sync.json");
    await fs.copyFile(path.join(__dirname, "fixtures/known-values.ld"), ld);
    await fs.writeFile(side, "original setup");
    const report = await engine.run(root);
    assert.equal(report.records[0].status, "no-video");
    const saved = JSON.parse(await fs.readFile(sync));
    assert.equal(saved.ldPath, path.basename(ld));
    const again = await engine.run(root);
    assert.equal(again.records[0].hash, report.records[0].hash);
    await fs.access(sync + ".backup");
    assert.equal(await fs.readFile(side, "utf8"), "original setup");
    await fs.writeFile(sync, '{"unrelated":true}');
    const fail = await engine.run(root);
    assert.equal(fail.records[0].status, "error");
    assert.equal(await fs.readFile(sync, "utf8"), '{"unrelated":true}');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
test("saved sync loads after restart and video resolution keeps offsets", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "racing-sync-registry-"));
  try {
    const { installFolderSync } = require("../electron/folder-sync.cjs");
    const { installAnalysisIPC } = require("../electron/analysis-files.cjs");
    const hash = "a".repeat(64),
      clip = path.join(root, "clip.mp4"),
      side = path.join(root, "a.sync.json");
    await fs.writeFile(clip, "test");
    await engine.atomicJSON(side, {
      kind: "ld-video-sync",
      version: 1,
      ldHash: hash,
      ldPath: "a.ld",
      clips: [{ path: "clip.mp4", ldOffset: 12.5, ldStart: 20, ldEnd: 30 }],
    });
    await engine.atomicJSON(path.join(root, "sync-folders.json"), {
      version: 1,
      folders: [root],
      records: [{ hash, path: side }],
    });
    const handlers = {},
      wc = { mainFrame: {} },
      ipcMain = { handle: (n, f) => (handlers[n] = f) };
    const api = installFolderSync(
      { ipcMain, dialog: {}, app: { getPath: () => root, on: () => {} } },
      () => ({ webContents: wc }),
    );
    installAnalysisIPC(ipcMain, () => ({ webContents: wc }), api.record);
    const r = await handlers["video-resolve"]({ sender: wc, senderFrame: wc.mainFrame }, hash);
    assert.equal(r.clips[0].ldOffset, 12.5);
    assert.equal(r.missing, 0);
    assert.ok(r.clips[0].url.startsWith("file:"));
    await assert.rejects(() => handlers["sync-folder-state"]({ sender: {}, senderFrame: {} }));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
