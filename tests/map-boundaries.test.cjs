// 테스트: 지도 강조선이 보간된 섹션 경계에 맞고 숏코스 경계 번호가 유지되는지 확인한다.

const { test } = require("node:test");
const assert = require("node:assert/strict");
test("map emphasis clips to inserted boundaries and short gate IDs remain stable", async () => {
  global.Image = class {};
  global.window = { devicePixelRatio: 1 };
  const { drawTrackMap } = await import("../src/features/track-map.js");
  const records = [];
  let path = [];
  const ctx = new Proxy(
    {
      measureText: () => ({ width: 10 }),
      beginPath: () => {
        path = [];
      },
      moveTo: (...a) => path.push(a),
      lineTo: (...a) => path.push(a),
      stroke() {
        records.push({ width: this.lineWidth, cap: this.lineCap, path: [...path] });
      },
    },
    { get: (o, k) => (k in o ? o[k] : () => {}) },
  );
  const canvas = {
    clientWidth: 800,
    clientHeight: 500,
    style: {},
    dataset: {},
    getContext: () => ctx,
  };
  const points = [0, 0.1, 0.13, 0.2, 0.3, 0.37, 0.4].map((t) => ({
    t,
    lat: 37.298,
    lon: 127.205 + t * 0.001,
  }));
  const track = {
    color: "#00ff00",
    points,
    sections: [{ id: 13, start: 0.13, end: 0.37, matched: true }],
  };
  drawTrackMap(canvas, [track], 6, {
    background: false,
    selectedIds: [13],
    visibleGates: [0, 1, 2, 3, 4, 5, 13, 14, 15, 16],
  });
  const thick = records.filter((r) => r.width === 4.5);
  assert.equal(thick.length, 3);
  assert.ok(thick.every((r) => r.cap === "butt"));
  assert.equal(records.filter((r) => r.width === 5).length, 2);
  records.length = 0;
  drawTrackMap(canvas, [], 5, {
    background: false,
    selectedIds: [16],
    visibleGates: [0, 1, 2, 3, 4, 5, 13, 14, 15, 16],
  });
  assert.equal(records.filter((r) => r.width === 5).length, 2);
});
