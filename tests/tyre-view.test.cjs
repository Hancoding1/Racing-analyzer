// 테스트: 타이어 센서 이름과 번호를 올바르게 골라 기록된 온도를 표시하는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("tyre channels exclude Inside, Insde and TPMS; numerical ordering and held samples", async () => {
  const { tyreChannels, tyreSample, tyreColor } = await import("../src/features/tyre-view.js");
  const channels = [
    "RR Temp9",
    "RR Inside Temp01",
    "RR Temp01",
    "RR Insde Temp03",
    "TPMS sensor Temp RR",
    "FL Temp 02",
  ].map((name) => ({ name, hz: 1 }));
  assert.deepEqual(
    tyreChannels(channels, "RR").map((c) => c.name),
    ["RR Temp01", "RR Temp9"],
  );
  const c = { hz: 1, count: 3, value: (i) => [20, 40, NaN][i] };
  assert.deepEqual(tyreSample(c, 0.9), { value: 20, time: 0 });
  assert.equal(tyreSample(c, 1).value, 40);
  assert.equal(tyreSample(c, 2), null);
  assert.equal(tyreSample(c, 3), null);
  assert.equal(tyreSample(c, -1), null);
  assert.equal(tyreColor(20, 20, 120), tyreColor(0, 20, 120));
  assert.equal(tyreColor(120, 20, 120), tyreColor(140, 20, 120));
  assert.equal(tyreColor(NaN, 20, 120), "#344253");
});
