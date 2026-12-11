// 테스트: 속도 적분으로 구한 거리와 선택 구간 분석값을 확인한다.

const test = require("node:test"),
  assert = require("node:assert/strict");
test("distance integration supports partial boundaries, inverse distance and rejects unknown units / invalid speed", async () => {
  const { distanceModel } = await import("../src/features/analysis.js");
  const c = {
    name: "Ground Speed",
    unit: "km/h",
    hz: 10,
    count: 101,
    value: () => 36,
  };
  const m = distanceModel([c], 0.25, 9.75);
  assert.ok(Math.abs(m.total - 95) < 1e-9);
  assert.ok(Math.abs(m.timeAt(45) - 4.75) < 1e-9);
  assert.equal(m.distanceAt(0.25), 0);
  assert.ok(Number.isNaN(m.timeAt(96)));
  assert.ok(Number.isNaN(m.distanceAt(10)));
  assert.equal(distanceModel([{ ...c, unit: "unknown" }], 0, 10), null);
  assert.equal(distanceModel([{ ...c, value: (i) => (i === 5 ? NaN : 36) }], 0, 10), null);
  const slow = distanceModel([{ ...c, value: () => 18 }], 0, 10),
    fast = distanceModel([c], 0, 10);
  assert.ok(Math.abs(slow.timeAt(40) - fast.timeAt(40) - 4) < 1e-9);
});
test("section metrics use half-open original samples, and braking requires explicit threshold", async () => {
  const { sectionMetrics } = await import("../src/features/analysis.js");
  const section = { start: 1, end: 4, matched: true };
  const channels = [
    {
      name: "Ground Speed",
      unit: "km/h",
      hz: 1,
      count: 5,
      value: (i) => [100, 80, 60, 90, 200][i],
    },
    {
      name: "Brake Pres Front",
      unit: "kPa",
      hz: 1,
      count: 5,
      value: (i) => [-2500, -2500, -2500, -2490, -2500][i],
    },
  ];
  const m = sectionMetrics(channels, section);
  assert.equal(m.minimum, 60);
  assert.equal(m.exit, 90);
  assert.equal(m.brakeStart, null);
  assert.equal(sectionMetrics(channels, section, -2495).brakeStart, 2);
  assert.equal(sectionMetrics(channels, { ...section, matched: false }), null);
});
