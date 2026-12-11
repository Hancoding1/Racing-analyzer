// 테스트: 메모리에서 내린 LD를 다시 읽을 때 파일 변경과 누락을 확인하는지 검사한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { installAnalysisIPC } = require("../electron/analysis-files.cjs");
test("lazy source reload validates sender, content hash, missing and changed files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ld-lazy-"));
  try {
    const file = path.join(dir, "original.ld");
    await fs.writeFile(file, "first");
    const handlers = {},
      frame = {},
      wc = { mainFrame: frame };
    installAnalysisIPC({ handle: (n, f) => (handlers[n] = f) }, () => ({
      webContents: wc,
    }));
    const e = { sender: wc, senderFrame: frame },
      info = await handlers["analysis-open"](e, file);
    assert.equal(info.path, file);
    const data = await handlers["analysis-read"](e, info.path, info.hash);
    assert.equal(Buffer.from(data.data).toString(), "first");
    await assert.rejects(() =>
      handlers["analysis-read"]({ sender: {}, senderFrame: frame }, file, info.hash),
    );
    await fs.writeFile(file, "changed");
    await assert.rejects(() => handlers["analysis-read"](e, file, info.hash), /등록 당시/);
    await fs.unlink(file);
    await assert.rejects(() => handlers["analysis-read"](e, file, info.hash));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
