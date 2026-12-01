// Piecewise-linear Ground Speed; integrate quadratically within each interval.
export function speedWeightedCrossing(speed, start, end, fraction) {
  const factor = { "km/h": 1 / 3.6, kph: 1 / 3.6, "m/s": 1, mph: 0.44704 }[
    speed?.unit?.trim().toLowerCase()
  ];
  if (
    !factor ||
    !speed?.hz ||
    fraction < 0 ||
    fraction > 1 ||
    !Number.isFinite(fraction) ||
    !(end > start) ||
    start < 0 ||
    end > (speed.count - 1) / speed.hz
  )
    return null;
  const sample = (t) => {
    const q = t * speed.hz,
      i = Math.floor(q),
      f = q - i;
    return (
      (speed.value(i) * (1 - f) + (f > 1e-10 ? speed.value(i + 1) * f : 0)) *
      factor
    );
  };
  const knots = [start];
  for (
    let i = Math.floor(start * speed.hz) + 1;
    i / speed.hz < end - 1e-10;
    i++
  )
    knots.push(i / speed.hz);
  knots.push(end);
  const velocities = knots.map(sample),
    areas = [];
  if (velocities.some((v) => !Number.isFinite(v) || v < 0)) return null;
  let total = 0;
  for (let i = 1; i < knots.length; i++) {
    const area =
      ((velocities[i - 1] + velocities[i]) / 2) * (knots[i] - knots[i - 1]);
    areas.push(area);
    total += area;
  }
  if (total <= 1e-8) return null;
  const target = total * fraction;
  let covered = 0;
  for (let i = 0; i < areas.length; i++) {
    if (covered + areas[i] >= target - 1e-10) {
      const dt = knots[i + 1] - knots[i],
        v = velocities[i],
        acc = (velocities[i + 1] - v) / dt;
      let lo = 0,
        hi = dt;
      for (let n = 0; n < 45; n++) {
        const mid = (lo + hi) / 2;
        if (v * mid + 0.5 * acc * mid * mid < target - covered) lo = mid;
        else hi = mid;
      }
      return { time: knots[i] + (lo + hi) / 2, totalDistance: total, fraction };
    }
    covered += areas[i];
  }
  return { time: end, totalDistance: total, fraction };
}
