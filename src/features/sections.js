import { speedWeightedCrossing } from "./speed-interpolation.js";
import { SECTION_PROFILE } from "./sections-config.js";
export function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    den = dx * dx + dy * dy;
  const u = den
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / den))
    : 0;
  return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
}
export function gpsPoints(channels, start, end) {
  if (channels.rtkPoints) return channels.rtkPoints.filter(p=>p.t>=start&&p.t<end);
  const normalize = (n) => n.toLowerCase().replace(/[^a-z]/g, "");
  const lat = channels.find(
    (c) =>
      ["gpslatitude", "latitude"].includes(normalize(c.name)) &&
      !c.error &&
      c.hz > 0,
  );
  const lon = channels.find(
    (c) =>
      ["gpslongitude", "longitude"].includes(normalize(c.name)) &&
      !c.error &&
      c.hz > 0,
  );
  if (!lat || !lon) return [];
  const hz = Math.min(lat.hz, lon.hz),
    stop = Math.min(end, lat.count / lat.hz, lon.count / lon.hz),
    points = [];
  for (let i = Math.ceil(start * hz); i < Math.ceil(stop * hz - 1e-7); i++) {
    const t = i / hz,
      a = lat.value(Math.min(lat.count - 1, Math.round(t * lat.hz))),
      o = lon.value(Math.min(lon.count - 1, Math.round(t * lon.hz)));
    if (
      Number.isFinite(a) &&
      Number.isFinite(o) &&
      Math.abs(a) <= 90 &&
      Math.abs(o) <= 180 &&
      (Math.abs(a) > 1 || Math.abs(o) > 1)
    )
      points.push({ t, lat: a, lon: o });
  }
  return points;
}
export function matchSections(points, profile = SECTION_PROFILE) {
  if (points.length < profile.gates.length)
    return {
      sections: [],
      gates: [],
      points,
      note: "선택 구간의 유효 GPS 샘플이 부족합니다.",
    };
  const lon0 = profile.gates[0][0][0],
    lat0 = profile.gates[0][0][1],
    kx = 111319.49 * Math.cos((lat0 * Math.PI) / 180),
    ky = 111319.49;
  const xy = (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky];
  const pts = points.map((p) => xy(p.lon, p.lat)),
    gates = profile.gates.map((g) => g.map((p) => xy(...p))),
    n = points.length;
  let prev = new Float64Array(n);
  prev.fill(Infinity);
  const parents = [];
  for (let g = 0; g < gates.length; g++) {
    const next = new Float64Array(n);
    next.fill(Infinity);
    const parent = new Int32Array(n);
    parent.fill(-1);
    let best = Infinity,
      bestIndex = -1;
    for (let i = 0; i < n; i++) {
      if (i > 0 && prev[i - 1] < best) {
        best = prev[i - 1];
        bestIndex = i - 1;
      }
      const d = distanceToSegment(pts[i], ...gates[g]);
      if (g === 0) {
        next[i] = d * d;
      } else if (bestIndex >= 0) {
        next[i] = best + d * d;
        parent[i] = bestIndex;
      }
    }
    parents.push(parent);
    prev = next;
  }
  let index = 0;
  for (let i = 1; i < n; i++) if (prev[i] < prev[index]) index = i;
  const matches = [];
  for (let g = gates.length - 1; g >= 0; g--) {
    if (index < 0)
      return {
        sections: [],
        gates: [],
        points,
        note: "순서에 맞는 섹션 경계를 찾지 못했습니다.",
      };
    matches[g] = {
      ...points[index],
      distanceM: distanceToSegment(pts[index], ...gates[g]),
      pointIndex: index,
    };
    index = parents[g][index];
  }
  const sections = profile.names.map((name, i) => ({
    id: i,
    name,
    start: matches[i].t,
    end: matches[i + 1].t,
    duration: matches[i + 1].t - matches[i].t,
    startDistanceM: matches[i].distanceM,
    endDistanceM: matches[i + 1].distanceM,
    matched:
      matches[i].distanceM <= profile.maxDistanceM &&
      matches[i + 1].distanceM <= profile.maxDistanceM,
  }));
  return {
    sections,
    gates: matches,
    points,
    note: `GPS 샘플을 선분에 가장 가깝게 대응했습니다(주행 순서 유지). ${profile.maxDistanceM} m 초과는 미일치로 표시합니다.`,
  };
}
// Use GPS samples on both sides of a cut; never invent a closest-point crossing.
export function gateCrossings(points, gate, speed) {
  const origin = gate[0],
    kx = 111319.49 * Math.cos((origin[1] * Math.PI) / 180),
    ky = 111319.49;
  const xy = (p) => [(p.lon - origin[0]) * kx, (p.lat - origin[1]) * ky],
    g = [(gate[1][0] - origin[0]) * kx, (gate[1][1] - origin[1]) * ky];
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0],
    found = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      dt = b.t - a.t;
    if (!(dt > 0) || dt > 0.25) continue;
    const p = xy(a),
      q = xy(b),
      v = [q[0] - p[0], q[1] - p[1]],
      den = cross(v, g);
    if (Math.abs(den) < 1e-9 || Math.hypot(...v) / dt > 100) continue;
    const ap = [-p[0], -p[1]],
      fraction = cross(ap, g) / den,
      u = cross(ap, v) / den;
    if (fraction < 0 || fraction > 1 || u < 0 || u > 1) continue;
    const weighted = speedWeightedCrossing(speed, a.t, b.t, fraction);
    if (!weighted) continue;
    found.push({
      t: weighted.time,
      lat: a.lat + fraction * (b.lat - a.lat),
      lon: a.lon + fraction * (b.lon - a.lon),
      fraction,
      before: a.t,
      after: b.t,
      distanceM: 0,
      matched: true,
    });
  }
  return found;
}
export function analyzeSections(channels, lap, profile = SECTION_PROFILE) {
  const points = gpsPoints(
    channels,
    Math.max(0, lap.start - 0.3),
    lap.end + 0.3,
  );
  const speed = channels.find(
    (c) => /^Ground Speed$/i.test(c.name) && !c.error && c.hz > 0,
  );
  const crossings = profile.gates
    .slice(1, -1)
    .map((g) =>
      gateCrossings(points, g, speed).filter(
        (c) => c.t > lap.start && c.t < lap.end,
      ),
    );
  const boundaries = [{ t: lap.start, matched: true, distanceM: 0 }];
  let previous = lap.start;
  for (const candidates of crossings) {
    const match = candidates.find((c) => c.t > previous);
    boundaries.push(match || { t: NaN, matched: false, distanceM: Infinity });
    if (match) previous = match.t;
  }
  boundaries.push({ t: lap.end, matched: true, distanceM: 0 });
  const boundaryPoint = (time, crossing) => {
    if (crossing && Number.isFinite(crossing.latitude))
      return {
        t: time,
        lat: crossing.latitude,
        lon: crossing.longitude,
        interpolated: true,
      };
    const i = points.findIndex((p) => p.t >= time);
    if (i < 0) return null;
    if (Math.abs(points[i].t - time) < 1e-9) return { ...points[i], t: time };
    if (i === 0 || points[i].t - points[i - 1].t > 0.25) return null;
    const a = points[i - 1],
      b = points[i],
      f = (time - a.t) / (b.t - a.t);
    return {
      t: time,
      lat: a.lat + f * (b.lat - a.lat),
      lon: a.lon + f * (b.lon - a.lon),
      interpolated: true,
    };
  };
  const endpoints = [
    boundaryPoint(lap.start, lap.alignment?.startCrossing),
    boundaryPoint(lap.end, lap.alignment?.endCrossing),
  ];
  const routePoints = insertBoundaryPoints(
    points,
    boundaries.concat(endpoints.filter(Boolean)),
    lap.start,
    lap.end,
  );
  return {
    points: routePoints,
    gates: boundaries,
    sections: profile.names.map((name, i) => ({
      id: profile.ids?.[i] ?? i,
      name,
      start: boundaries[i].t,
      end: boundaries[i + 1].t,
      duration: boundaries[i + 1].t - boundaries[i].t,
      startDistanceM: boundaries[i].distanceM,
      endDistanceM: boundaries[i + 1].distanceM,
      matched:
        boundaries[i].matched &&
        boundaries[i + 1].matched &&
        boundaries[i + 1].t > boundaries[i].t,
    })),
    note: "실제 경계선 교차와 Ground Speed 적분 비율로 통과 시각을 보간합니다. 교차가 없거나 속도 데이터가 없으면 미검출입니다.",
  };
}

// Insert geometric line intersections at their speed-weighted timestamps.
// Prefer synthetic boundaries over an original point at the same timestamp.
export function insertBoundaryPoints(points, boundaries, start, end) {
  const byTime = new Map(
    points.filter((p) => p.t >= start && p.t <= end).map((p) => [p.t, p]),
  );
  for (const p of boundaries)
    if (
      Number.isFinite(p?.t) &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon) &&
      p.t >= start &&
      p.t <= end
    )
      byTime.set(p.t, { ...p, interpolated: true });
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}
