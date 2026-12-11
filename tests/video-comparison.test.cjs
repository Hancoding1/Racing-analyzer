// 테스트: 코스 위치에 따른 영상 시점과 재생 속도 조절, 랩별 지도 위치를 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("course comparison interpolates only valid neighbouring positions", async () => {
  const { comparisonTime } = await import("../src/features/video-comparison.js");
  const rows = [
    { t: 10, d: 100 },
    { t: 11, d: 120 },
    { t: 12, d: NaN },
    { t: 13, d: 140 },
    { t: 14, d: 160 },
  ];
  assert.equal(comparisonTime(rows, 110), 10.5);
  assert.equal(comparisonTime(rows, 150), 13.5);
  assert(Number.isNaN(comparisonTime(rows, 130)));
  assert(Number.isNaN(comparisonTime(rows, 99)));
  assert(
    Number.isNaN(
      comparisonTime(
        [
          { t: 0, d: 0 },
          { t: 1, d: 100 },
        ],
        50,
      ),
    ),
  );
});
test("video map positions use the given lap time and fresh RTK, never another lap", async () => {
  const { videoMapPoint } = await import("../src/features/video-overlay.js");
  const sample = (c, t) => (c ? { value: c.value(t) } : null);
  const channels = [
    { name: "GPS Latitude", value: (t) => 37 + t / 100 },
    { name: "GPS Longitude", value: (t) => 127 + t / 100 },
  ];
  channels.rtkPoints = [{ t: 2, lon: 127.7, lat: 37.7 }];
  assert.equal(videoMapPoint({ valid: true, time: 2, channels }, sample).source, "RTK");
  const old = videoMapPoint({ valid: true, time: 3, channels }, sample);
  assert.equal(old.source, "GPS");
  assert.equal(old.x, 127.03);
  assert.notDeepEqual(old, videoMapPoint({ valid: true, time: 4, channels }, sample));
  assert.equal(videoMapPoint({ valid: false, time: 2, channels }, sample), null);
});
test("distance video clock follows faster laps by rate rather than repeated seeks", async () => {
  const { comparisonPlaybackStep: step } = await import("../src/features/video-comparison.js");
  let state = null,
    actual = 0,
    seeks = 0;
  for (let i = 0; i < 600; i++) {
    const target = i * 0.033 * 1.2;
    const next = step(state, target, actual, i * 33, true, 1, "clip");
    if (next.seek) {
      seeks++;
      actual = target;
    }
    actual += next.playbackRate * 0.033;
    state = next;
  }
  assert(seeks <= 1, "steady comparison should not repeatedly seek: " + seeks);
  assert(Math.abs(actual - 600 * 0.033 * 1.2) < 0.15);
  assert(step(state, 100, actual, 20000, false, 1, "clip").seek, "paused scrub seeks precisely");
  assert(step(state, 0, actual, 20000, true, 1, "new-clip").seek, "chapter changes seek");
});
