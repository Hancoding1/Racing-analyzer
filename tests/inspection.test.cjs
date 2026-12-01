const { test } = require("node:test");
const assert = require("node:assert/strict");
test("time data tip selects one actual point using each channel's plotted scale", async () => {
  const { nearestTime } = await import("../src/features/inspection.js");
  const a = {
      start: 0,
      end: 3,
      channel: { hz: 1, count: 3, unit: "G", value: (i) => i },
    },
    b = {
      start: 0,
      end: 3,
      channel: { hz: 1, count: 3, unit: "rpm", value: (i) => 900 - i * 100 },
    };
  const p = {
    left: 0,
    right: 300,
    top: 0,
    bottom: 300,
    from: 0,
    end: 3,
    scales: { G: { min: 0, max: 3 }, rpm: { min: 0, max: 1000 } },
  };
  const hit = nearestTime([a, b], p, 101, 61);
  assert.equal(hit.trace, b);
  assert.equal(hit.point.x, 1);
  assert.equal(hit.point.y, 800);
  assert.equal(hit.point.yi, 1);
  assert.equal(nearestTime([{ ...b, hidden: true }], p, 101, 61), null);
  assert.equal(nearestTime([a], { ...p, from: 2, end: 3 }, 1, 100).point.yi, 2);
});
test("XY selection finds actual nearest visible sample, skips hidden traces and zoom-clipped data", async () => {
  const { nearestXY } = await import("../src/features/inspection.js");
  const x = { hz: 1, count: 4, value: (i) => i },
    y = { hz: 1, count: 4, value: (i) => i * 2 };
  const t = { start: 0, end: 4, xChannel: x, channel: y };
  const p = {
    left: 0,
    right: 300,
    top: 0,
    bottom: 300,
    xmin: 0,
    xmax: 3,
    ymin: 0,
    ymax: 6,
    from: 0,
    end: 4,
  };
  const hit = nearestXY([t], p, 201, 101);
  assert.equal(hit.point.x, 2);
  assert.equal(hit.point.y, 4);
  assert.equal(hit.point.time, 2);
  assert.equal(nearestXY([{ ...t, hidden: true }], p, 201, 101), null);
  assert.equal(
    nearestXY([t], { ...p, xmin: 2.5, xmax: 3 }, 100, 100).point.x,
    3,
  );
  const boundary=nearestXY([t], { ...p, from: 1.1, end: 1.5 }, 100, 100);
  assert.ok(boundary.point.interpolated);
  assert.ok(boundary.point.time>=1.1 && boundary.point.time<=1.5);
});
