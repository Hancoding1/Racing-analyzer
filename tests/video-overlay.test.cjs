// 테스트: GG 궤적이 시간 범위와 랩 경계를 지키고 결측을 이어 붙이지 않는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("GG trail is limited to two seconds, respects lap boundaries and leaves invalid samples as gaps", async () => {
  const { videoGGTrail } = await import("../src/features/video-overlay.js");
  const { recordedVideoSample } = await import("../src/features/video-studio.js");
  const channels = [
    {
      name: "G Force Lat",
      unit: "G",
      hz: 25,
      count: 500,
      value: (i) => (i === 240 ? NaN : i / 25),
    },
    {
      name: "G Force Long",
      unit: "G",
      hz: 10,
      count: 200,
      value: (i) => i / 10,
    },
  ];
  const trail = videoGGTrail(channels, 10, 0, recordedVideoSample);
  assert.equal(trail[0].t, 8);
  assert.equal(trail.at(-1).t, 10);
  assert(trail.some((p) => Number.isNaN(p.x)));
  assert.equal(videoGGTrail(channels, 10, 9, recordedVideoSample)[0].t, 9);
  assert.deepEqual(videoGGTrail([], 10, 0, recordedVideoSample), []);
  assert.equal(videoGGTrail(channels, 10, 0, recordedVideoSample, 5)[0].t, 5);
  assert.equal(videoGGTrail(channels, 10.03, 0, recordedVideoSample, 0).length, 1);
  channels[0].unit = "m/s2";
  assert.deepEqual(videoGGTrail(channels, 10, 0, recordedVideoSample), []);
});
