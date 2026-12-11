// 테스트: 저장된 목록을 복원하는 중 파일을 추가해도 기존 목록과 설정이 남는지 확인한다.

const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  vm = require("vm"),
  path = require("path");
const source = fs.readFileSync(path.join(__dirname, "../src/app.js"), "utf8");
const restore = source.slice(
  source.indexOf("async function restoreSessionLibrary()"),
  source.indexOf("async function reconnectSession("),
);
const load = source.slice(
  source.indexOf("async function loadFiles("),
  source.indexOf("const board = attachWorkspace("),
);
test("import waits for saved library restoration, retaining dormant files and fallback settings", async () => {
  let release;
  const gate = new Promise((r) => (release = r)),
    notices = [];
  const old = {
    id: 7,
    name: "20260417-original.ld",
    analysisHash: "old",
    analysisSettings: { conditions: { FL_spring: "KEEP" } },
    metadata: {},
    selected: [],
  };
  const ctx = {
    state: { sessions: [] },
    window: { ldAnalysisFiles: {} },
    loading: false,
    restoringLibrary: false,
    libraryRestoreTask: Promise.resolve(),
    nextSession: 1,
    collapsedSessionDates: new Set(),
    SETTINGS: { maxFileSizeMB: 512 },
    tyreDistribution: { restore() {} },
    fileSettingStore: async (action, key) => {
      if (key === "session-library-v1") {
        await gate;
        return { records: [old] };
      }
      throw Error("one settings read failed");
    },
    metadataData: () => ({ channels: [] }),
    applyDailySetup() {},
    compareSessionFiles: () => 0,
    refreshSessions() {},
    renderFocus() {},
    syncComparison() {},
    status: (m) => notices.push(m),
    $: () => ({ disabled: false }),
    ldFingerprint: async () => "new",
    parseLD: () => ({}),
    addData: async () => ctx.state.sessions.push({ id: 8, name: "new.ld" }),
    ensureSessionLoaded: async () => true,
    setFocus: async () => {},
    Set,
    console,
  };
  vm.createContext(ctx);
  vm.runInContext(restore + "\n" + load, ctx);
  ctx.libraryRestoreTask = ctx.restoreSessionLibrary();
  const incoming = ctx.loadFiles([
    { name: "new.ld", size: 10, arrayBuffer: async () => new ArrayBuffer(10) },
  ]);
  await Promise.resolve();
  assert.equal(ctx.state.sessions.length, 0);
  release();
  await incoming;
  assert.equal(ctx.state.sessions.length, 2);
  assert.equal(ctx.state.sessions[0].name, old.name);
  assert.equal(ctx.state.sessions[0].resident, false);
  assert.equal(ctx.state.sessions[0].analysisSettings.conditions.FL_spring, "KEEP");
  assert.equal(ctx.loading, false);
});
