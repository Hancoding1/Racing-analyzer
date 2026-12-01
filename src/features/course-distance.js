// Fixed course coordinate, independent of the distance driven on each lap.
export function courseProjector(profile) {
  const lat0 = profile.centerline.lat[0],
    lon0 = profile.centerline.lon[0],
    kx = 111319.49 * Math.cos((lat0 * Math.PI) / 180),
    ky = 111319.49;
  const points = profile.s_m.map((s, i) => ({
    x: (profile.centerline.lon[i] - lon0) * kx,
    y: (profile.centerline.lat[i] - lat0) * ky,
    s,
  }));
  const L = profile.length_m,
    start = profile.gates.find((g) => g.type === "start").station;
  return (lon, lat, reference = null, maxStep = Infinity) => {
    const x = (lon - lon0) * kx,
      y = (lat - lat0) * ky;
    let best = Infinity,
      station = NaN;
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length],
        dx = b.x - a.x,
        dy = b.y - a.y,
        den = dx * dx + dy * dy;
      if (!den) continue;
      const f = Math.max(
          0,
          Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / den),
        ),
        d = (x - a.x - f * dx) ** 2 + (y - a.y - f * dy) ** 2;
      const candidate = a.s + f * ((i + 1 === points.length ? L : b.s) - a.s);
      const distance = (((start - candidate) % L) + L) % L;
      if (Number.isFinite(reference)) {
        const delta = Math.abs(((distance - reference + L * 1.5) % L) - L / 2);
        if (delta > maxStep) continue;
      }
      if (d < best) {
        best = d;
        station = candidate;
      }
    }
    return {
      distance: (((start - station) % L) + L) % L,
      offset: Math.sqrt(best),
    };
  };
}
export function courseDistanceModel(profile, result, lap, channels) {
  const project = courseProjector(profile),
    L = profile.length_m;
  let previous = null;
  const rows = result.points.map((p) => {
    const dt = previous ? p.t - previous.t : Infinity;
    // Nearby parallel/crossing course segments must not steal a GPS sample.
    // 100 m/s is a generous physical bound, plus 10 m for GPS jitter.
    const continuous = dt >= 0 && dt <= 1;
    const q = project(
      p.lon,
      p.lat,
      continuous ? previous.d : null,
      continuous ? 10 + 100 * dt : Infinity,
    );
    if (q.offset <= 30 && Number.isFinite(q.distance))
      previous = { t: p.t, d: q.distance };
    let d = q.distance;
    if (lap.alignment?.startCrossing && p.t - lap.start < 1 && d > L - 30)
      d -= L;
    if (lap.alignment?.endCrossing && lap.end - p.t < 1 && d < 30) d += L;
    return { t: p.t, d: q.offset <= 30 ? d : NaN };
  });
  // Aligned finish/start intersections are exactly the JSON origin.
  for (const p of rows) {
    if (lap.alignment?.startCrossing && Math.abs(p.t - lap.start) < 1e-8)
      p.d = 0;
    if (lap.alignment?.endCrossing && Math.abs(p.t - lap.end) < 1e-8) p.d = L;
  }
  const speed = channels.find(
    (c) => /^Ground Speed$/i.test(c.name) && !c.error && c.hz > 0,
  );
  const unit = { "km/h": 1 / 3.6, kph: 1 / 3.6, "m/s": 1, mph: 0.44704 }[
    speed?.unit?.toLowerCase()
  ];
  function area(a, b) {
    if (!unit || a < 0 || b > (speed.count - 1) / speed.hz) return NaN;
    const sample = (t) => {
      const q = t * speed.hz,
        i = Math.floor(q),
        f = q - i;
      return (
        (speed.value(i) * (1 - f) + (f > 1e-9 ? speed.value(i + 1) * f : 0)) *
        unit
      );
    };
    let sum = 0,
      t = a,
      v = sample(a);
    while (t < b - 1e-10) {
      const next = Math.min(
          b,
          (Math.floor(t * speed.hz + 1e-8) + 1) / speed.hz,
        ),
        w = sample(next);
      if (!Number.isFinite(v) || !Number.isFinite(w) || v < 0 || w < 0)
        return NaN;
      sum += ((v + w) / 2) * (next - t);
      t = next;
      v = w;
    }
    return sum;
  }
  return {
    length: L,
    distanceAt(t) {
      if (!rows.length || t < rows[0].t || t > rows.at(-1).t) return NaN;
      let a = 0,
        b = rows.length - 1;
      while (b - a > 1) {
        let m = (a + b) >> 1;
        if (rows[m].t <= t) a = m;
        else b = m;
      }
      const p = rows[a],
        q = rows[b];
      if (Math.abs(t - p.t) < 1e-9) return p.d;
      if (Math.abs(t - q.t) < 1e-9) return q.d;
      if (
        q.t - p.t > 0.25 ||
        !Number.isFinite(p.d) ||
        !Number.isFinite(q.d) ||
        Math.abs(q.d - p.d) > 50
      )
        return NaN;
      const total = area(p.t, q.t),
        part = area(p.t, t);
      if (!Number.isFinite(total) || !Number.isFinite(part)) return NaN;
      const f = total > 1e-9 ? part / total : (t - p.t) / (q.t - p.t);
      return p.d + (q.d - p.d) * f;
    },
  };
}
