// 테스트: 코스 기준 거리 투영과 속도 기반 위치 보간을 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("course projection uses fixed JSON station in both courses", async () => {
  const { courseProjector } = await import("../src/features/course-distance.js");
  const { TRACK_PROFILES } = await import("../src/features/track-profiles.js");
  for (const profile of Object.values(TRACK_PROFILES)) {
    const project = courseProjector(profile),
      start = profile.gates.find((g) => g.type === "start").station,
      L = profile.length_m;
    for (const i of [100, 500, 1000]) {
      const q = project(profile.centerline.lon[i], profile.centerline.lat[i]);
      assert.ok(q.offset < 1e-5);
      assert.ok(Math.abs(q.distance - ((((start - profile.s_m[i]) % L) + L) % L)) < 1e-5);
    }
  }
});
test("GPS intervals use integrated speed fractions and reject off-course or missing speed", async () => {
  const { courseDistanceModel } = await import("../src/features/course-distance.js");
  const p = {
    length_m: 400,
    s_m: [0, 100, 200, 300],
    centerline: { lon: [127, 127.001, 127.001, 127], lat: [37, 37, 37.001, 37.001] },
    gates: [{ type: "start", station: 100 }],
  };
  const points = [
      { t: 0, lon: 127.0009, lat: 37 },
      { t: 0.2, lon: 127.0007, lat: 37 },
    ],
    lap = { start: 0, end: 0.2 };
  const speed = { name: "Ground Speed", unit: "m/s", hz: 10, count: 3, value: (i) => 10 + i * 10 };
  const m = courseDistanceModel(p, { points }, lap, [speed]);
  assert.ok(Math.abs(m.distanceAt(0.1) - 17.5) < 1e-5);
  assert.ok(Number.isNaN(m.distanceAt(0.3)));
  assert.ok(Number.isNaN(courseDistanceModel(p, { points }, lap, []).distanceAt(0.1)));
  assert.ok(
    Number.isNaN(
      courseDistanceModel(p, { points: [{ t: 0, lon: 128, lat: 38 }] }, lap, [speed]).distanceAt(0),
    ),
  );
});
