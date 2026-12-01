const { test } = require("node:test");
const assert = require("node:assert/strict");
const channel = (name, hz, seconds, fn, unit = "") => ({
  name,
  hz,
  count: hz * seconds,
  unit,
  raw: (i) => fn(i / hz),
  value: (i) => fn(i / hz),
});
test("lap counter boundaries retain partial first/last and lap numbering", async () => {
  const { detectLaps } = await import("../src/features/laps.js");
  const r = await detectLaps([
    channel("Lap Number", 10, 85, (t) =>
      t < 10 ? 5 : t < 40 ? 6 : t < 70 ? 7 : 8,
    ),
  ]);
  assert.deepEqual(
    r.laps.map((l) => [l.number, l.start, l.end]),
    [
      [5, 0, 10],
      [6, 10, 40],
      [7, 40, 70],
      [8, 70, 85],
    ],
  );
  assert.equal(r.laps[0].partialStart, true);
  assert.equal(r.laps[1].partialStart, false);
  assert.equal(r.laps[1].partialEnd, false);
  assert.equal(r.laps.at(-1).partialEnd, true);
});
test("lap timer milliseconds fallback is explicitly estimated; jitter is rejected", async () => {
  const { detectLaps } = await import("../src/features/laps.js");
  const r = await detectLaps([
    channel("Lap Time", 10, 95, (t) => (t % 30) * 1000, "ms"),
  ]);
  assert.deepEqual(
    r.laps.map((l) => l.start),
    [0, 30, 60, 90],
  );
  assert.match(r.source, /추정/);
  const bad = await detectLaps([
    channel("Lap Number", 10, 30, (t) => (t === 10 ? 2 : 1)),
  ]);
  assert.equal(bad.laps.length, 0);
  const backwards = await detectLaps([
    channel("Lap Number", 10, 30, (t) => (t < 10 ? 2 : t < 20 ? 3 : 1)),
  ]);
  assert.equal(backwards.laps.length, 0);
  assert.equal(
    await detectLaps(
      [channel("Lap Number", 10, 30, (t) => (t < 10 ? 1 : 2))],
      () => true,
    ),
    null,
  );
});
test("half-open slices have no missing or duplicated samples across mixed Hz", async () => {
  const { sampleRange, makeLaps } = await import("../src/features/laps.js");
  const laps = makeLaps([0, 0.17, 0.93, 2], 2);
  for (const hz of [10, 20, 50, 100]) {
    const c = channel("Speed", hz, 2, (t) => t),
      ranges = laps.map((l) => sampleRange(c, l.start, l.end));
    assert.equal(
      ranges.reduce((n, r) => n + r.count, 0),
      c.count,
    );
    assert.equal(ranges[0].from, 0);
    assert.equal(ranges.at(-1).to, c.count);
    for (let i = 1; i < ranges.length; i++)
      assert.equal(ranges[i - 1].to, ranges[i].from);
  }
  assert.equal(
    sampleRange(
      channel("short", 10, 1, (t) => t),
      1,
      2,
    ).count,
    0,
  );
  assert.equal(sampleRange({ count: 5, hz: 0 }, 0, 2).count, 0);
});
test("manual boundaries validate order, range and finite numbers", async () => {
  const { parseManualBoundaries } = await import("../src/features/laps.js");
  assert.deepEqual(
    parseManualBoundaries("0, 30.5, 60", 70).map((l) => l.duration),
    [30.5, 29.5, 10],
  );
  for (const bad of [
    "",
    "0, 20, 10",
    "-1,10",
    "NaN",
    "Infinity",
    "0,0",
    "0,71",
  ])
    assert.throws(() => parseManualBoundaries(bad, 70));
});
test("selected-lap CSV retains original sample and session/lap time", async () => {
  const { sliceChannel } = await import("../src/features/laps.js");
  const { buildRangeCSV } = await import("../src/features/csv-export.js");
  const c = channel("Speed", 10, 5, (t) => t * 2, "km/h"),
    view = sliceChannel(c, 2, 3);
  const text = await (await buildRangeCSV(view, 2)).text(),
    lines = text.trim().split("\r\n");
  assert.equal(lines.length, 11);
  assert.equal(lines[1], "20,2,0,4,4");
  assert.ok(lines.at(-1).startsWith("29,2.9,"));
});
