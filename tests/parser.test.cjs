// 테스트: LD 채널의 해석, 손상된 파일 처리와 기본 통계 계산을 확인한다.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const fixture = () => {
  const b = fs.readFileSync(path.join(__dirname, "fixtures/known-values.ld"));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
test("LD metadata, Hz, integer/float decoding and scaling", async () => {
  const { parseLD } = await import("../src/features/ld-parser.js");
  const d = parseLD(fixture());
  assert.equal(d.meta.driver, "Test Driver");
  assert.equal(d.meta.vehicle, "Test Car");
  assert.equal(d.meta.venue, "Test Track");
  assert.equal(d.channels.length, 5);
  assert.equal(d.channels[0].hz, 10);
  assert.equal(d.channels[1].hz, 20);
  assert.equal(d.channels[0].value(1), 7.5);
  assert.equal(d.channels[0].value(2), 3);
  assert.equal(d.channels[1].value(1), 2000.25);
  assert.equal(d.channels[2].value(3), -2);
  assert.equal(d.channels[3].value(1), -2.25);
  assert.equal(d.channels[4].value(3), 2147483647);
});
test("damaged headers, cycles and unreadable channels", async () => {
  const { parseLD } = await import("../src/features/ld-parser.js");
  assert.throws(() => parseLD(new ArrayBuffer(20)));
  let b = fixture(),
    v = new DataView(b),
    p = v.getUint32(8, true);
  v.setUint32(p + 4, p, true);
  assert.throws(() => parseLD(b), /순환/);
  b = fixture();
  v = new DataView(b);
  v.setUint16(p + 18, 99, true);
  assert.match(parseLD(b).channels[0].error, /미지원/);
  b = fixture();
  v = new DataView(b);
  v.setInt16(p + 28, 0, true);
  assert.match(parseLD(b).channels[0].error, /scale/);
  b = fixture();
  v = new DataView(b);
  v.setUint32(p + 8, b.byteLength - 1, true);
  assert.match(parseLD(b).channels[0].error, /범위/);
});
test("statistics ignore non-finite data and support cancellation", async () => {
  const { calculateStatistics } = await import("../src/features/statistics.js");
  const c = { count: 4, value: (i) => [1, 2, 3, NaN][i] };
  assert.deepEqual(await calculateStatistics(c), {
    min: 1,
    max: 3,
    mean: 2,
    valid: 3,
  });
  assert.equal(await calculateStatistics(c, () => true), null);
});
test("CSV preserves values and handles unsafe channel names", async () => {
  const { buildChannelCSV } = await import("../src/features/csv-export.js");
  const c = {
    name: "=test",
    unit: "",
    count: 2,
    hz: 10,
    value: (i) => i * 2,
    raw: (i) => i,
  };
  const text = await (await buildChannelCSV(c)).text();
  assert.ok(text.includes("1,0.1,2,1"));
  assert.ok(text.includes('"\'=test"'));
});
