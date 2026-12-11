// 테스트: RTK CSV의 단위 변환, 빈 값 처리와 저장 후 복원을 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("RTK CSV telemetry converts units, preserves empty cells and gaps and roundtrips saved values", async () => {
  const { parseRTKCSV, rtkTelemetrySlice, rtkSlice, attachRTKChannels } =
    await import("../src/features/rtk.js");
  const csv =
    "timestamp,hpLat,hpLon,carrSoln,gnssFixOk,hAcc,speed,accX,gyroZ,heading\n,deg,deg,,,mm,mm/s,m/s^2,deg/s,deg\n2026-08-21 00:00:00.000,37,127,2,1,20,10000,,2,359\n2026-08-21 00:00:00.200,37.00001,127.00001,2,1,20,20000,3,4,1\n2026-08-21 00:00:04.000,37.00002,127.00002,2,1,20,30000,4,5,2";
  const d = parseRTKCSV(csv),
    settings = JSON.parse(
      JSON.stringify({ rtk: { points: rtkSlice(d, 0, 5), telemetry: rtkTelemetrySlice(d, 0, 5) } }),
    );
  const s = { duration: 5, data: { channels: [] }, analysisSettings: settings };
  attachRTKChannels(s);
  const channel = (n) => s.data.channels.find((c) => c.name === "[RTK] " + n);
  assert.equal(channel("속도").value(0), 36);
  assert.equal(channel("속도").value(1), 54);
  assert(Number.isNaN(channel("가속도 X").value(0)));
  assert(Number.isNaN(channel("가속도 X").value(1)));
  assert.equal(channel("가속도 X").value(2), 3);
  assert.equal(channel("자이로 Z").value(1), 3);
  assert.equal(channel("진행 방향").value(1), 0);
  assert(Number.isNaN(channel("속도").value(20)));
});
