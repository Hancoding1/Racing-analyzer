// Distance and delta are derived estimates; source channels are never modified.
export function distanceModel(channels, start, end) {
  const speed = channels.find(
    (c) => /^Ground Speed$/i.test(c.name) && !c.error && c.hz > 0,
  );
  const factor = { "km/h": 1 / 3.6, kph: 1 / 3.6, "m/s": 1, mph: 0.44704 }[
    speed?.unit?.toLowerCase()
  ];
  if (
    !speed ||
    !factor ||
    !(end > start) ||
    start < 0 ||
    end > (speed.count - 1) / speed.hz
  )
    return null;
  const times = [start],
    distances = [0];
  const sample = (t) => {
    const i = Math.floor(t * speed.hz),
      f = t * speed.hz - i;
    return (
      (speed.value(i) * (1 - f) + (f ? speed.value(i + 1) * f : 0)) * factor
    );
  };
  let previous = sample(start),
    total = 0;
  if (!Number.isFinite(previous) || previous < 0) return null;
  for (
    let i = Math.floor(start * speed.hz) + 1;
    i <= Math.ceil(end * speed.hz);
    i++
  ) {
    const t = Math.min(end, i / speed.hz),
      v = sample(t);
    if (!Number.isFinite(v) || v < 0) return null;
    total += ((previous + v) / 2) * (t - times.at(-1));
    times.push(t);
    distances.push(total);
    previous = v;
  }
  const interpolate = (xs, ys, q) => {
    if (!Number.isFinite(q) || q < xs[0] || q > xs.at(-1)) return NaN;
    let a = 0,
      b = xs.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (xs[m] <= q) a = m;
      else b = m;
    }
    return xs[b] === xs[a]
      ? ys[a]
      : ys[a] + ((ys[b] - ys[a]) * (q - xs[a])) / (xs[b] - xs[a]);
  };
  return {
    start,
    end,
    total,
    distanceAt: (t) => interpolate(times, distances, t),
    timeAt: (d) => interpolate(distances, times, d),
  };
}
export function sectionMetrics(channels, section, threshold = null) {
  if (!section?.matched) return null;
  const speed = channels.find(
    (c) => /^Ground Speed$/i.test(c.name) && !c.error && c.hz > 0,
  );
  const brake = channels.find(
    (c) =>
      /Brake Pres Front|Brake Pedal Pos/i.test(c.name) && !c.error && c.hz > 0,
  );
  let minimum = Infinity,
    exit = NaN,
    brakeStart = null;
  if (speed)
    for (
      let i = Math.ceil(section.start * speed.hz);
      i < Math.min(speed.count, Math.ceil(section.end * speed.hz));
      i++
    ) {
      const v = speed.value(i);
      if (Number.isFinite(v)) {
        minimum = Math.min(minimum, v);
        exit = v;
      }
    }
  if (brake && Number.isFinite(threshold))
    for (
      let i = Math.ceil(section.start * brake.hz);
      i < Math.min(brake.count, Math.ceil(section.end * brake.hz));
      i++
    )
      if (brake.value(i) > threshold) {
        brakeStart = i / brake.hz - section.start;
        break;
      }
  return {
    minimum: Number.isFinite(minimum) ? minimum : NaN,
    exit,
    unit: speed?.unit || "",
    brakeStart,
    brakeUnit: brake?.unit || "",
  };
}
