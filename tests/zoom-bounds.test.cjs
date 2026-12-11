// 테스트: 축소와 확대 범위가 데이터의 전체 범위를 벗어나지 않는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("XY zoom cannot shrink data beyond full extent and keeps off-centre zoom inside bounds", async () => {
  const { clampXYView } = await import("../src/features/xy-chart.js");
  const b = { xmin: -10, xmax: 110, ymin: 0, ymax: 100 };
  assert.deepEqual(clampXYView({ xmin: -1e10, xmax: 1e10, ymin: -1e10, ymax: 1e10 }, b), b);
  assert.deepEqual(clampXYView({ xmin: 100, xmax: 120, ymin: -10, ymax: 10 }, b), {
    xmin: 90,
    xmax: 110,
    ymin: 0,
    ymax: 20,
  });
  assert.deepEqual(clampXYView({ xmin: NaN, xmax: NaN, ymin: 4, ymax: 2 }, b), b);
});
