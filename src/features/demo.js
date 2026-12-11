// LD 파일 없이 화면을 살펴볼 수 있도록 데모 주행 데이터를 만든다.

export function createDemoData() {
  const duration = 205,
    boundaries = [12, 74, 134, 197];
  const lap = (t) => boundaries.filter((x) => x <= t).length + 1;
  const local = (t) => t - [0, ...boundaries].filter((x) => x <= t).at(-1);
  const phase = (t) => (local(t) / (lap(t) === 3 ? 60 : 62)) * Math.PI * 6;
  const make = (id, name, unit, hz, fn) => ({
    id,
    name,
    short: name,
    unit,
    hz,
    count: duration * hz,
    type: "float64 (demo)",
    raw: (i) => fn(i / hz),
    value: (i) => fn(i / hz),
  });
  return {
    meta: {
      driver: "Demo Driver",
      vehicle: "GT3 · 합성 데이터",
      venue: "Demo Circuit",
    },
    channels: [
      make(
        0,
        "Ground Speed",
        "km/h",
        50,
        (t) => 150 + 65 * Math.sin(phase(t)) + 12 * Math.cos(t * 1.2),
      ),
      make(1, "Throttle Pos", "%", 20, (t) =>
        Math.max(0, Math.min(100, 65 + 55 * Math.sin(phase(t)))),
      ),
      make(2, "Brake Pos", "%", 100, (t) => Math.max(0, 90 * (-Math.sin(phase(t)) - 0.35))),
      make(3, "Engine RPM", "rpm", 25, (t) => 5500 + 1700 * Math.sin(phase(t))),
      make(4, "Steering Angle", "deg", 50, (t) => 40 * Math.sin(phase(t) + 1)),
      make(5, "Lap Number", "", 10, lap),
      make(6, "Lap Time", "s", 20, local),
    ],
  };
}
