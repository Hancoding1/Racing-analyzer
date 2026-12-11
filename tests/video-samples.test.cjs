// 테스트: 영상 센서 표시가 기록 주기를 따르는지, 저장된 패턴 매칭에 두 축의 근거가 있는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("video HUD holds recorded samples at each channel Hz without interpolation", async () => {
  const { recordedVideoSample: sample } = await import("../src/features/video-studio.js");
  const slow = { hz: 1, count: 3, value: (i) => [20, 40, 60][i] };
  const fast = { hz: 25, count: 100, value: (i) => i };
  assert.equal(sample(slow, 0.99).value, 20);
  assert.equal(sample(slow, 1).value, 40);
  assert.equal(sample(fast, 0.039).index, 0);
  assert.equal(sample(fast, 0.04).index, 1);
  assert.equal(sample(fast, 0.079).value, 1);
  assert.equal(sample(slow, 2.999).value, 60);
  assert.equal(sample(slow, 3), null);
  assert.equal(sample(slow, -0.1), null);
  assert.equal(sample(slow, NaN), null);
  assert.equal(sample(fast, 0.2).index, 5, "seeking backwards uses original index");
  assert.equal(sample({ hz: 10, count: 2, value: () => NaN }, 0.1).value.toString(), "NaN");
});
test("new pattern links require evidence in both acceleration axes", () => {
  const records = Object.values(require("../src/video-sync.json"));
  const clips = records.flatMap((r) =>
    r.clips.filter((c) => ["gopro-pattern", "dji-ld-imu"].includes(c.source)),
  );
  assert(clips.length > 0);
  for (const c of clips) {
    assert(Math.abs(c.validation.lateralCorrelation) > 0.9);
    assert(c.validation.longitudinalCorrelation > 0.8);
    assert(c.ldEnd > c.ldStart);
    assert(c.ldStart - c.ldOffset >= -1e-6);
    assert(c.ldEnd - c.ldOffset <= c.duration + 1e-6);
  }
});
