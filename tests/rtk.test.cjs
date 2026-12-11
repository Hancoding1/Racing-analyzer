// 테스트: RTK CSV의 실제 시각, 좌표 정밀도, 품질 정보와 결측 처리를 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("RTK CSV keeps actual timestamps, high precision, fixed quality and gaps", async () => {
  const { parseRTKCSV, rtkSlice, rtkLookup } = await import("../src/features/rtk.js");
  const text =
    "timestamp,hpLat,hpLon,carrSoln,gnssFixOk,hAcc\n,deg,deg,,,mm\n2026-08-21 00:00:00.000000,37.123456789,127.123456789,2,1,15\n2026-08-21 00:00:00.100000,37.2,127.2,1,1,15\n2026-08-21 00:00:02.000000,37.3,127.3,2,1,1500\n2026-08-21 00:00:04.000000,37.4,127.4,2,1,15";
  const p = parseRTKCSV(text),
    out = rtkSlice(p, 0, 5);
  assert.equal(p.rows.length, 4);
  assert.equal(out.length, 2);
  assert.equal(out[0].lat, 37.123456789);
  assert.equal(out[1].t, 4);
  assert.equal(rtkLookup(p.rows, -1), null);
  assert.throws(() => parseRTKCSV("timestamp,lat\n0,37"));
});
