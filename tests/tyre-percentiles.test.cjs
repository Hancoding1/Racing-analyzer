// 테스트: 사용자가 정한 진한 띠와 옅은 띠의 백분위 계산 및 저장을 확인한다.

const test = require("node:test"),
  assert = require("node:assert/strict");
test("custom percentile bounds use interpolated ranks at each position", async () => {
  const { bandQuantiles, validBandRange } = await import("../src/features/tyre-distribution.js");
  const values = [68, 70, 72, 73, 75, 77, 79, 82, 90];
  const b = bandQuantiles(values, 20, 80);
  assert.equal(b.q1, 71.2);
  assert.equal(b.q3, 80.2);
  assert.equal(b.median, 75);
  assert.equal(b.min, 68);
  assert.equal(b.max, 90);
  assert.equal(bandQuantiles([10, 20, 30, 40, NaN], 0, 100).q3, 40);
  for (const pair of [
    [80, 20],
    [25, 25],
    [-1, 50],
    [0, 101],
    [NaN, 75],
  ]) {
    assert.equal(validBandRange(...pair), false);
    assert.throws(() => bandQuantiles(values, ...pair), RangeError);
  }
});
test("percentile controls apply, reject invalid input, and roundtrip saved bounds", async () => {
  const nodes = new Map();
  function node() {
    return {
      value: "",
      hidden: false,
      setCustomValidity(m) {
        this.error = m;
      },
      reportValidity() {},
      get valueAsNumber() {
        return this.value === "" ? NaN : Number(this.value);
      },
      append() {},
      prepend() {},
      setAttribute() {},
      querySelector(s) {
        if (!nodes.has(s)) nodes.set(s, node());
        return nodes.get(s);
      },
    };
  }
  const host = node();
  host.hidden = true;
  global.document = { getElementById: () => host, createElement: () => node() };
  try {
    const { createTyreDistribution } = await import("../src/features/tyre-distribution.js");
    let changes = 0;
    const d = createTyreDistribution({ sessions: () => [], changed: () => changes++ });
    const lo = nodes.get(".band-low"),
      hi = nodes.get(".band-high");
    lo.value = "20";
    hi.value = "80";
    lo.onchange();
    assert.equal(d.snapshot().bandLow, 20);
    assert.equal(d.snapshot().bandHigh, 80);
    assert.equal(changes, 1);
    lo.value = "90";
    lo.onchange();
    assert(lo.error);
    assert.equal(d.snapshot().bandLow, 20);
    const lightLo = nodes.get(".light-low"),
      lightHi = nodes.get(".light-high");
    lightLo.value = "5";
    lightHi.value = "95";
    lightLo.onchange();
    assert.equal(d.snapshot().lightBandLow, 5);
    assert.equal(d.snapshot().lightBandHigh, 95);
    lightLo.value = "";
    lightLo.onchange();
    assert(lightLo.error);
    assert.equal(d.snapshot().lightBandLow, 5);
    const saved = d.snapshot();
    d.restore({});
    assert.equal(d.snapshot().bandLow, 25);
    assert.equal(d.snapshot().lightBandLow, 0);
    assert.equal(d.snapshot().lightBandHigh, 100);
    d.restore(saved);
    assert.equal(lightLo.value, 5);
    assert.equal(lightHi.value, 95);
    assert.equal(lo.value, 20);
    assert.equal(hi.value, 80);
    assert.equal(d.snapshot().bandHigh, 80);
  } finally {
    delete global.document;
  }
});

test("light percentile limits interpolate tails and keep true extrema", async () => {
  const { bandQuantiles } = await import("../src/features/tyre-distribution.js");
  const b = bandQuantiles([68, 70, 72, 73, 75, 77, 79, 82, 90], 20, 80, 5, 95);
  assert.equal(b.lightLow, 68.8);
  assert.equal(b.lightHigh, 86.8);
  assert.equal(b.min, 68);
  assert.equal(b.max, 90);
  assert.equal(b.median, 75);
  assert.throws(() => bandQuantiles([1, 2], 25, 75, 95, 5), RangeError);
});
