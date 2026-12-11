// 테스트: 같은 위치의 랩별 온도로 분포 띠를 계산하고 빈 구간을 건너뛰는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("temperature bands use per-position lap quantiles and reject sample gaps", async () => {
  const { bandQuantiles, seriesValue } = await import("../src/features/tyre-distribution.js");
  assert.deepEqual(bandQuantiles([10, 20, 30, 40, NaN]), {
    min: 10,
    lightLow: 10,
    lightHigh: 40,
    q1: 17.5,
    median: 25,
    q3: 32.5,
    max: 40,
    n: 4,
  });
  assert.equal(bandQuantiles([]), null);
  assert.equal(
    seriesValue(
      [
        { t: 0, x: 100, y: 20 },
        { t: 1, x: 120, y: 40 },
      ],
      110,
    ),
    30,
  );
  assert.ok(
    Number.isNaN(
      seriesValue(
        [
          { t: 0, x: 100, y: 20 },
          { t: 3, x: 120, y: 40 },
        ],
        110,
      ),
    ),
  );
  assert.ok(
    Number.isNaN(
      seriesValue(
        [
          { t: 0, x: 120, y: 20 },
          { t: 1, x: 100, y: 40 },
        ],
        110,
      ),
    ),
  );
});
