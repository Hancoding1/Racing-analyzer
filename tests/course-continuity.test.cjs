// 테스트: 가까운 다른 코스로 위치가 튀거나 끊긴 데이터를 잘못 이어 붙이지 않는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("parallel track projection follows prior station instead of nearest opposite leg", async () => {
  const { courseProjector } = await import("../src/features/course-distance.js");
  const p = {
    length_m: 220,
    s_m: [0, 100, 110, 210],
    centerline: {
      lon: [127, 127.001, 127.001, 127],
      lat: [37, 37, 37.00008, 37.00008],
    },
    gates: [{ type: "start", station: 100 }],
  };
  const project = courseProjector(p);
  const initial = project(127.0006, 37);
  const nearest = project(127.0005, 37.00005);
  const continued = project(127.0005, 37.00005, initial.distance, 20);
  assert.ok(Math.abs(nearest.distance - initial.distance) > 50);
  assert.ok(Math.abs(continued.distance - 50) < 0.001);
  assert.ok(continued.offset < 30);
});
test("distribution refuses impossible distance jumps and nonfinite points but keeps valid peaks", async () => {
  const { seriesValue } = await import("../src/features/tyre-distribution.js");
  assert.ok(
    Number.isNaN(
      seriesValue(
        [
          { t: 0, x: 1493, y: 59 },
          { t: 1, x: 2699, y: 57 },
        ],
        2000,
      ),
    ),
  );
  assert.ok(
    Number.isNaN(
      seriesValue(
        [
          { t: 0, x: 0, y: 50 },
          { t: 1, x: NaN, y: 70 },
          { t: 2, x: 100, y: 80 },
        ],
        50,
      ),
    ),
  );
  assert.equal(
    seriesValue(
      [
        { t: 0, x: 1493, y: 59 },
        { t: 1, x: 1555, y: 57 },
        { t: 2, x: 1618, y: 56 },
      ],
      1555,
    ),
    57,
  );
});
