// 테스트: 저장된 GoPro 연결 정보에 두 가속도 축의 근거와 이어지는 영상 정보가 있는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("2025 chapter chains have two-axis evidence and preserve logger time jumps", () => {
  const records = Object.values(require("../src/video-sync.json"));
  const files = new Set();
  for (const r of records)
    for (const c of r.clips.filter((c) => c.source === "gopro-imu")) {
      files.add(c.path);
      assert(c.validation.lateralCorrelation > 0.8);
      assert(c.validation.longitudinalCorrelation > 0.9);
      assert(c.patternAnchor.correlation > 0.97);
      assert(c.patternAnchor.correlation - c.patternAnchor.runnerCorrelation > 0.3);
      assert(c.ldEnd > c.ldStart);
      assert(c.ldStart - c.ldOffset >= -1e-6);
      assert(c.ldEnd - c.ldOffset <= c.duration + 1e-6);
      if (c.validation.independentChapterOffsetDifference != null)
        assert(Math.abs(c.validation.independentChapterOffsetDifference) < 0.2);
    }
  assert.equal(files.size, 5);
  const r = records.find((r) => r.ldPath.endsWith("20251031-006370001.ld"));
  const clips = r.clips.filter((c) => c.chapter === 3);
  assert.equal(clips.length, 2);
  assert(Math.abs(clips[0].ldOffset - clips[1].ldOffset - 10) < 1e-5);
  assert.equal(clips[0].ldEnd, clips[1].ldStart);
  assert(r.clips[0].ldStart >= 275, "Do not falsely align old paddock records");
});
