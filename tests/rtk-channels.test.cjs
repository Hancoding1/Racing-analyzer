// 테스트: RTK 채널의 보간과 복원 과정에서 LD 채널이나 결측 구간이 손상되지 않는지 확인한다.

const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("RTK graph channels interpolate short gaps, retain LD channels, and restore without duplicates", async () => {
  const { attachRTKChannels } = await import("../src/features/rtk.js");
  const s = {
    data: { channels: [{ id: 0, name: "GPS Latitude" }] },
    duration: 5,
    analysisSettings: {
      rtk: {
        points: [
          { t: 0, lat: 37, lon: 127 },
          { t: 0.2, lat: 37.2, lon: 127.2 },
          { t: 4, lat: 38, lon: 128 },
        ],
      },
    },
  };
  attachRTKChannels(s);
  assert.equal(s.data.channels[0].name, "GPS Latitude");
  assert.equal(s.data.channels[1].name, "[RTK] 위도");
  assert.equal(s.data.channels[1].value(1), 37.1);
  assert(Number.isNaN(s.data.channels[1].value(20)));
  attachRTKChannels(s);
  assert.equal(s.data.channels.length, 3);
  s.analysisSettings.rtk = null;
  attachRTKChannels(s);
  assert.equal(s.data.channels.length, 1);
  assert.equal(s.data.channels.rtkPoints, undefined);
});
