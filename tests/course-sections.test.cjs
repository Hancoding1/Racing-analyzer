// 테스트: 숏코스 섹션 순서와 경계 보간값을 확인한다.

const { test } = require("node:test");
const assert = require("node:assert/strict");
test("short route uses 1-5, 5end to14start,14-16 with speed-weighted crossings", async () => {
  const { TRACK_PROFILES } = await import("../src/features/track-profiles.js");
  const { courseSectionProfile } = await import("../src/features/sections-config.js");
  const { analyzeSections } = await import("../src/features/sections.js");
  const p = TRACK_PROFILES.short,
    L = p.length_m,
    start = p.gates.find((g) => g.type === "start").station,
    hz = 20,
    speed = 15,
    end = L / speed;
  const coord = (field, i) => {
    const q = (((start - (i / hz) * speed) % L) + L) % L;
    let a = 0,
      b = p.s_m.length;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (p.s_m[m] <= q) a = m;
      else b = m;
    }
    const j = b === p.s_m.length ? 0 : b,
      f = (q - p.s_m[a]) / ((j === 0 ? L : p.s_m[b]) - p.s_m[a]);
    return p.centerline[field][a] + f * (p.centerline[field][j] - p.centerline[field][a]);
  };
  const channels = [
    { name: "GPS Latitude", hz, count: Math.ceil(end * hz) + 2, value: (i) => coord("lat", i) },
    { name: "GPS Longitude", hz, count: Math.ceil(end * hz) + 2, value: (i) => coord("lon", i) },
    { name: "Ground Speed", unit: "m/s", hz, count: Math.ceil(end * hz) + 2, value: () => speed },
  ];
  const r = analyzeSections(channels, { start: 0, end }, courseSectionProfile("short"));
  assert.deepEqual(
    r.sections.map((s) => s.id),
    [0, 1, 2, 3, 4, 16, 13, 14, 15],
  );
  assert.ok(
    r.sections.every((s) => s.matched),
    JSON.stringify(r.sections),
  );
  assert.ok(Math.abs(r.sections.reduce((v, s) => v + s.duration, 0) - end) < 1e-7);
  const missing = analyzeSections(
    channels.filter((c) => c.name !== "Ground Speed"),
    { start: 0, end },
    courseSectionProfile("short"),
  );
  assert.ok(missing.sections.every((s) => !s.matched));
});
test("fractional boundary samples use original bracketing values without extrapolation", async () => {
  const { interpolateChannel } = await import("../src/features/boundary-samples.js");
  const c = { hz: 10, count: 3, value: (i) => [0, 10, 20][i] };
  assert.ok(Math.abs(interpolateChannel(c, 0.035) - 3.5) < 1e-12);
  assert.equal(interpolateChannel(c, 0.16), 16);
  assert.ok(Number.isNaN(interpolateChannel(c, 0.21)));
});
