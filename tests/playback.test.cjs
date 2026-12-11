// 테스트: 각 랩의 시작 시간과 채널 기록 주기를 반영해 재생 값을 구하는지 확인한다.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const c = (hz) => ({ hz, count: hz * 10, value: (i) => i / hz });
test("playback uses shared relative seconds with each lap origin and unequal Hz", async () => {
  const { sampleAt } = await import("../src/features/playback.js");
  const trace = { start: 2, end: 5, channel: c(25), xChannel: c(20) };
  const point = sampleAt(trace, 0.05);
  assert.equal(point.xi, 41);
  assert.equal(point.yi, 51);
  assert.equal(point.x, 2.05);
  assert.equal(point.y, 2.04);
  const other = sampleAt({ ...trace, start: 4, end: 7 }, 0.05);
  assert.equal(other.x, 4.05);
  assert.equal(sampleAt(trace, 3).time, 5);
  assert.equal(sampleAt(trace, 3.01), null);
  assert.equal(sampleAt({ ...trace, hidden: true }, 1), null);
});
test("playback does not clamp past channel end or bridge invalid samples", async () => {
  const { sampleAt } = await import("../src/features/playback.js");
  assert.equal(sampleAt({ start: 0, end: 20, channel: c(25) }, 11), null);
  assert.equal(sampleAt({ start: 0, end: 5, channel: { ...c(25), value: () => NaN } }, 1), null);
  const boundary = sampleAt({ start: 0.02, end: 5, channel: c(25), xChannel: c(20) }, 0);
  assert.ok(boundary.interpolated);
  assert.ok(Math.abs(boundary.x - 0.02) < 1e-9);
  assert.ok(Math.abs(boundary.y - 0.02) < 1e-9);
});
