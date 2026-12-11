// D, E 드라이브 경로 다시 찾는거 확인

const test = require("node:test");
const assert = require("node:assert/strict");
const { candidates, resolveDrivePath } = require("../electron/drive-path.cjs");
const file = { isFile: () => true };
const missing = () => Object.assign(new Error("Missing"), { code: "ENOENT" });

test("drive fallback preserves folders and supports both directions", () => {
  assert.deepEqual(candidates("E:\\2026\\gps\\drive.csv"), [
    "E:\\2026\\gps\\drive.csv",
    "D:\\2026\\gps\\drive.csv",
  ]);
  assert.deepEqual(candidates("d:/video/a.mp4"), ["d:/video/a.mp4", "E:/video/a.mp4"]);
  assert.deepEqual(candidates("C:/video/a.mp4"), ["C:/video/a.mp4"]);
});
test("original file wins when both drives contain the path", async () => {
  const seen = [];
  assert.equal(
    await resolveDrivePath("E:/a.ld", async (p) => {
      seen.push(p);
      return file;
    }),
    "E:/a.ld",
  );
  assert.deepEqual(seen, ["E:/a.ld"]);
});
test("missing original uses alternate drive and missing both rejects", async () => {
  assert.equal(
    await resolveDrivePath("E:/a.ld", async (p) => {
      if (p.startsWith("E:")) throw missing();
      return file;
    }),
    "D:/a.ld",
  );
  await assert.rejects(
    resolveDrivePath("E:/a.ld", async () => {
      throw missing();
    }),
    { code: "ENOENT" },
  );
});
test("permission errors and directories do not silently select another file", async () => {
  await assert.rejects(
    resolveDrivePath("E:/a.ld", async () => {
      throw Object.assign(new Error("Denied"), { code: "EACCES" });
    }),
    { code: "EACCES" },
  );
  await assert.rejects(
    resolveDrivePath("E:/a.ld", async () => ({ isFile: () => false })),
    /Expected a file/,
  );
});
