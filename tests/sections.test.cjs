// 테스트: 섹션 검출 순서와 GPS 유효 범위, 랩 시간 표시를 확인한다.

const { test } = require("node:test");
const assert = require("node:assert/strict");
test("lap display rounds milliseconds with minute rollover", async () => {
  const { formatLapTime } = await import("../src/format.js");
  assert.equal(formatLapTime(128.9), "2분 08초 900");
  assert.equal(formatLapTime(59.9996), "1분 00초 000");
  assert.equal(formatLapTime(NaN), "—");
});
test("section boundaries use nearest line sample, preserve order, reject far GPS", async () => {
  const { distanceToSegment, matchSections, gpsPoints } =
    await import("../src/features/sections.js");
  assert.equal(distanceToSegment([9, 1], [0, 0], [10, 0]), 1);
  assert.equal(distanceToSegment([12, 0], [0, 0], [10, 0]), 2);
  const profile = {
    names: ["A", "B"],
    maxDistanceM: 50,
    gates: [0, 0.001, 0.002].map((d) => [
      [127 + d, 37],
      [127 + d, 37.001],
    ]),
  };
  const points = [0, 0.0005, 0.001, 0.0015, 0.002].map((d, i) => ({
    t: i / 20,
    lon: 127 + d,
    lat: 37.0009,
  }));
  const result = matchSections(points, profile);
  assert.deepEqual(
    result.gates.map((g) => g.pointIndex),
    [0, 2, 4],
  );
  assert.ok(result.sections.every((s) => s.matched));
  assert.equal(result.sections[0].duration, 0.1);
  const far = matchSections(
    points.map((p) => ({ ...p, lat: 38 })),
    profile,
  );
  assert.ok(far.sections.every((s) => !s.matched));
  assert.deepEqual(gpsPoints([], 0, 10), []);
  assert.equal(matchSections([], profile).sections.length, 0);
});
test("completed held lap time is cross-checked with running timer and coarse counter", async () => {
  const { recordedLapBoundaries } = await import("../src/features/recorded-laps.js");
  const channel = (name, hz, fn, unit = "s") => ({
    name,
    hz,
    count: 100 * hz,
    unit,
    value: (i) => fn(i / hz),
  });
  const channels = [
    channel("Lap Time", 100, (t) => (t < 40.48 ? 0 : t < 72.48 ? 30 : 32)),
    channel("Running Lap Time", 10, (t) => (t < 40.4 ? t - 10.4 : t < 72.4 ? t - 40.4 : t - 72.4)),
    channel("Lap Number", 1, (t) => (t < 41 ? 0 : t < 73 ? 1 : 2), "count"),
  ];
  const result = recordedLapBoundaries(channels, 100);
  const full = result.laps.filter((l) => !l.partialStart && !l.partialEnd);
  assert.equal(full.length, 2);
  assert.ok(Math.abs(full[0].start - 10.4) < 1e-7);
  assert.ok(Math.abs(full[0].end - 40.4) < 1e-7);
  assert.deepEqual(
    full.map((l) => l.recordedDuration),
    [30, 32],
  );
  assert.equal(
    recordedLapBoundaries(
      channels.map((c) => (c.name === "Running Lap Time" ? { ...c, value: () => 50 } : c)),
      100,
    ),
    null,
  );
});
test("section timing includes scope endpoints and does not require the old outside gates", async () => {
  const { analyzeSections } = await import("../src/features/sections.js");
  const profile = {
    names: ["1", "2", "3"],
    maxDistanceM: 50,
    gates: [-1, 0.001, 0.002, 1].map((d) => [
      [127 + d, 37],
      [127 + d, 37.001],
    ]),
  };
  const channels = [
    { name: "GPS Latitude", hz: 10, count: 100, value: () => 37.0005 },
    { name: "GPS Longitude", hz: 10, count: 100, value: (i) => 127 + i * 0.00003 },
    { name: "Ground Speed", hz: 10, count: 100, unit: "m/s", value: () => 30 },
  ];
  for (const partialEnd of [false, true]) {
    const lap = { start: 0.035, end: 9.975, partialEnd };
    const result = analyzeSections(channels, lap, profile);
    assert.equal(result.sections.length, 3);
    assert.ok(result.sections.every((s) => s.matched));
    assert.equal(result.sections[0].start, lap.start);
    assert.equal(result.sections[2].end, lap.end);
    assert.ok(
      Math.abs(result.sections.reduce((v, s) => v + s.duration, 0) - (lap.end - lap.start)) < 1e-8,
    );
  }
});
test("gate extension adds exactly 2m at each end and keeps center fixed", async () => {
  const { extendGate } = await import("../src/features/sections-config.js");
  const gate = [
      [127, 37],
      [127.0001, 37.00005],
    ],
    out = extendGate(gate, 2),
    kx = 111319.49 * Math.cos((37.000025 * Math.PI) / 180),
    ky = 111319.49;
  for (let i = 0; i < 2; i++)
    assert.ok(
      Math.abs(Math.hypot((out[i][0] - gate[i][0]) * kx, (out[i][1] - gate[i][1]) * ky) - 2) < 1e-7,
    );
  assert.ok(Math.abs(out[0][0] + out[1][0] - gate[0][0] - gate[1][0]) < 1e-12);
  assert.ok(Math.abs(out[0][1] + out[1][1] - gate[0][1] - gate[1][1]) < 1e-12);
});
