// 테스트: 파일별 설정 저장과 재불러오기, 다른 파일의 설정 보호를 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  { installAnalysisIPC } = require("../electron/analysis-files.cjs");
test("sidecar fingerprints, save/reopen, queued writes and invalid existing files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ld-analysis-"));
  try {
    const filename = path.join(dir, "sample.ld");
    await fs.writeFile(filename, "test-ld");
    const handlers = {},
      frame = {},
      wc = { mainFrame: frame };
    installAnalysisIPC({ handle: (name, fn) => (handlers[name] = fn) }, () => ({
      webContents: wc,
    }));
    const event = { sender: wc, senderFrame: frame },
      opened = await handlers["analysis-open"](event, filename);
    assert.equal(opened.record, null);
    const record = {
      kind: "ld-analysis",
      version: 1,
      hash: opened.hash,
      settings: { chosen: { FL: 4 } },
      updatedAt: 1,
    };
    await handlers["analysis-save"](event, opened.token, record);
    assert.deepEqual((await handlers["analysis-open"](event, filename)).record, record);
    await assert.rejects(() =>
      handlers["analysis-save"](event, opened.token, { ...record, hash: "bad" }),
    );
    await assert.rejects(() =>
      handlers["analysis-open"]({ sender: {}, senderFrame: frame }, filename),
    );
    await Promise.all([
      handlers["analysis-save"](event, opened.token, { ...record, updatedAt: 2 }),
      handlers["analysis-save"](event, opened.token, { ...record, updatedAt: 3 }),
    ]);
    assert.equal((await handlers["analysis-open"](event, filename)).record.updatedAt, 3);
    await fs.writeFile(filename.replace(".ld", ".analysis.json"), "unrelated");
    await assert.rejects(() => handlers["analysis-save"](event, opened.token, record));
    assert.equal(await fs.readFile(filename.replace(".ld", ".analysis.json"), "utf8"), "unrelated");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
