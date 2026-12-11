// 테스트: 출발선 통과 방향과 유효 범위, 속도 기반 통과 시간 계산을 확인한다.

const { test } = require("node:test");
const assert = require("node:assert/strict");
test("Ground Speed weighting integrates acceleration, splits speed knots and rejects missing speed", async () => {
  const { speedWeightedCrossing } = await import("../src/features/start-alignment.js");
  const speed = { hz: 10, count: 21, unit: "m/s", value: (i) => 10 + i };
  const half = speedWeightedCrossing(speed, 0, 1, 0.5);
  assert.ok(Math.abs(half.time - (Math.sqrt(250) - 10) / 10) < 1e-10);
  assert.equal(half.totalDistance, 15);
  assert.ok(half.time > 0.5);
  const sub = speedWeightedCrossing(speed, 0.035, 0.987, 0.37);
  const integral = (t) => 10 * t + 5 * t * t;
  assert.ok(
    Math.abs((integral(sub.time) - integral(0.035)) / (integral(0.987) - integral(0.035)) - 0.37) <
      1e-10,
  );
  assert.equal(speedWeightedCrossing({ ...speed, value: () => 0 }, 0, 1, 0.5), null);
  assert.equal(speedWeightedCrossing({ ...speed, unit: "unknown" }, 0, 1, 0.5), null);
  assert.equal(speedWeightedCrossing({ ...speed, value: () => NaN }, 0, 1, 0.5), null);
  assert.equal(speedWeightedCrossing(speed, 0, 3, 0.5), null);
});
test("JSON start crossing checks direction, gate extent, GPS gaps and uses speed timestamp", async () => {
  const { detectStartCrossings, trackStartGeometry } =
    await import("../src/features/start-alignment.js");
  const { TRACK_PROFILES } = await import("../src/features/track-profiles.js");
  const profile = TRACK_PROFILES.long,
    geo = trackStartGeometry(profile),
    len = Math.hypot(...geo.forward),
    u = geo.forward.map((v) => v / len),
    kx = 111319.49 * Math.cos((geo.origin[1] * Math.PI) / 180);
  const make = (reverse = false, offset = 0, hz = 10) => {
    const dis = [-2, -1, 1, 2, 3].map((v) => (reverse ? -v : v)),
      g = [geo.b[0] - geo.a[0], geo.b[1] - geo.a[1]],
      gl = Math.hypot(...g);
    return [
      {
        name: "GPS Latitude",
        hz,
        count: 5,
        value: (i) =>
          geo.origin[1] +
          ((geo.a[1] + geo.b[1]) / 2 + dis[i] * u[1] + (offset * g[1]) / gl) / 111319.49,
      },
      {
        name: "GPS Longitude",
        hz,
        count: 5,
        value: (i) =>
          geo.origin[0] + ((geo.a[0] + geo.b[0]) / 2 + dis[i] * u[0] + (offset * g[0]) / gl) / kx,
      },
      { name: "Ground Speed", hz: 100, count: 600, unit: "m/s", value: () => 20 },
    ];
  };
  const c = detectStartCrossings(make(), profile, 0.5);
  assert.equal(c.length, 1);
  assert.ok(Math.abs(c[0].time - 0.15) < 1e-7);
  assert.equal(detectStartCrossings(make(true), profile, 0.5).length, 0);
  assert.equal(detectStartCrossings(make(false, 50), profile, 0.5).length, 0);
  assert.equal(detectStartCrossings(make(false, 0, 1), profile, 5).length, 0);
});
