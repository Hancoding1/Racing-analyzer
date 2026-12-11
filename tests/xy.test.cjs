// 테스트: 서로 다른 기록 주기의 XY 데이터와 랩·섹션 범위 처리를 확인한다.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const c = (hz, fn, count = hz * 2) => ({ hz, count, value: (i) => fn(i / hz) });
test("XY pairs align unequal sample rates by time and preserve values", async () => {
  const { xyPairs } = await import("../src/features/xy-chart.js");
  const x = c(20, (t) => t * 100),
    y = c(25, (t) => t * 10),
    pairs = [...xyPairs(x, y, 0, 1)];
  assert.equal(pairs.length, 20);
  assert.equal(pairs[1].xi, 1);
  assert.equal(pairs[1].yi, 1);
  assert.equal(pairs[1].x, 5);
  assert.equal(pairs[1].y, 0.4);
  for (const p of pairs) assert.ok(Math.abs(p.xi / 20 - p.yi / 25) <= 0.0200001);
});
test("XY scopes exclude samples outside lap/section and invalid values", async () => {
  const { xyPairs } = await import("../src/features/xy-chart.js");
  const pairs = [
    ...xyPairs(
      c(20, (t) => t),
      c(25, (t) => (t === 0.12 ? NaN : t)),
      0.051,
      0.2,
    ),
  ];
  assert.ok(pairs.length > 0);
  for (const p of pairs) {
    assert.ok(p.xi / 20 >= 0.051 && p.xi / 20 < 0.2);
    assert.ok(p.yi / 25 >= 0.051 && p.yi / 25 < 0.2);
    assert.ok(Number.isFinite(p.y));
  }
  assert.equal(
    [
      ...xyPairs(
        c(0, (t) => t),
        c(20, (t) => t),
        0,
        1,
      ),
    ].length,
    0,
  );
  assert.equal(
    [
      ...xyPairs(
        c(20, (t) => Infinity),
        c(20, (t) => t),
        0,
        1,
      ),
    ].length,
    0,
  );
});
