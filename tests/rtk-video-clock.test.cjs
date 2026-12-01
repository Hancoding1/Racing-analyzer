const { test } = require("node:test");
const assert = require("node:assert/strict");
test("RTK follows discontinuous LD UTC segments without filling the skipped interval", async () => {
  const { alignRTKClockSegments, rtkSlice } =
    await import("../src/features/rtk.js");
  const rows = [0, 1, 2, 50, 101, 102, 103].map((t) => [t, 37, 127, 2, 1, 0.1]);
  const data = {
    base: 1000,
    rows,
    samples: rows.map((r) => [r[0], 60]),
    fields: [["speed", "Speed", "km/h", 1]],
  };
  const aligned = alignRTKClockSegments(data, [
    { base: 1000, start: 0, end: 2 },
    { base: 1100, start: 2, end: 4 },
  ]);
  assert.deepEqual(
    aligned.samples.map((r) => r[0]),
    [0, 1, 2, 3],
  );
  assert.deepEqual(
    rtkSlice(aligned, 0, 4).map((r) => r.t),
    [0, 1, 2, 3],
  );
  assert.equal(data.rows.length, 7);
});
test("DJI automatic mappings have independent RTK trajectory and rotation evidence", () => {
  const records = Object.values(require("../src/video-sync.json"));
  let count = 0;
  for (const record of records)
    for (const clip of record.clips.filter((c) => c.source === "dji-rtk")) {
      count++;
      assert(clip.validation.correlation > 0.94);
      assert(
        clip.validation.correlation - clip.validation.runnerCorrelation > 0.15,
      );
      assert(clip.validation.medianMeters < 8);
      assert(clip.ldEnd > clip.ldStart);
      assert(clip.ldStart - clip.ldOffset >= -1e-6);
      assert(clip.ldEnd - clip.ldOffset <= clip.duration + 1e-6);
      assert(
        record.rtkSync.segments.some(
          (s) => clip.ldStart >= s.start && clip.ldEnd <= s.end,
        ),
      );
    }
  assert(count > 0);
});
