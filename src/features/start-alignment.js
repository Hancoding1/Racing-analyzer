import { extendGate } from "./sections-config.js";
import { TRACK_PROFILES } from "./track-profiles.js";
import { gpsPoints } from "./sections.js";
export { speedWeightedCrossing } from "./speed-interpolation.js";
import { speedWeightedCrossing } from "./speed-interpolation.js";
function stationCoordinate(profile, coordinates, station) {
  const s = profile.s_m,
    L = profile.length_m,
    q = ((station % L) + L) % L;
  let a = 0,
    b = s.length;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (s[m] <= q) a = m;
    else b = m;
  }
  const end = b === s.length ? L : s[b],
    j = b === s.length ? 0 : b,
    f = (q - s[a]) / (end - s[a]);
  return [
    coordinates.lon[a] + f * (coordinates.lon[j] - coordinates.lon[a]),
    coordinates.lat[a] + f * (coordinates.lat[j] - coordinates.lat[a]),
  ];
}
export function trackStartGeometry(profile) {
  const station = profile.gates.find((g) => g.type === "start")?.station;
  if (!Number.isFinite(station)) return null;
  const origin = stationCoordinate(profile, profile.centerline, station),
    kx = 111319.49 * Math.cos((origin[1] * Math.PI) / 180),
    ky = 111319.49;
  const project = (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * ky];
  const gateCoordinates = extendGate(
    [
      stationCoordinate(profile, profile.edges.left, station),
      stationCoordinate(profile, profile.edges.right, station),
    ],
    2,
  );
  const a = project(gateCoordinates[0]),
    b = project(gateCoordinates[1]);
  // Both supplied profiles have ordered gates in decreasing station direction.
  const before = project(
      stationCoordinate(profile, profile.centerline, station + 5),
    ),
    after = project(
      stationCoordinate(profile, profile.centerline, station - 5),
    );
  return {
    gateCoordinates,
    origin,
    a,
    b,
    forward: [after[0] - before[0], after[1] - before[1]],
    project,
  };
}
export function detectStartCrossings(channels, profile, duration) {
  const geometry = trackStartGeometry(profile),
    speed = channels.find(
      (c) => /^Ground Speed$/i.test(c.name) && !c.error && c.hz > 0,
    );
  if (!geometry || !speed) return [];
  const points = gpsPoints(channels, 0, duration),
    out = [];
  const { a, b, forward, project } = geometry,
    g = [b[0] - a[0], b[1] - a[1]],
    cross = (x, y) => x[0] * y[1] - x[1] * y[0];
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1],
      next = points[i],
      dt = next.t - previous.t;
    if (dt <= 0 || dt > 0.25) continue;
    const p = project([previous.lon, previous.lat]),
      q = project([next.lon, next.lat]),
      v = [q[0] - p[0], q[1] - p[1]],
      den = cross(v, g);
    if (
      Math.abs(den) < 1e-9 ||
      v[0] * forward[0] + v[1] * forward[1] <= 0 ||
      Math.hypot(...v) / dt > 100
    )
      continue;
    const ap = [a[0] - p[0], a[1] - p[1]],
      fraction = cross(ap, g) / den,
      u = cross(ap, v) / den;
    const margin = 0;
    if (fraction < 0 || fraction > 1 || u < -margin || u > 1 + margin) continue;
    const weighted = speedWeightedCrossing(speed, previous.t, next.t, fraction);
    if (!weighted || weighted.totalDistance / dt < 1) continue;
    if (out.length && weighted.time - out.at(-1).time < 5) continue;
    out.push({
      ...weighted,
      before: previous.t,
      after: next.t,
      gateFraction: u,
      latitude: previous.lat + fraction * (next.lat - previous.lat),
      longitude: previous.lon + fraction * (next.lon - previous.lon),
    });
  }
  return out;
}
export function alignLapStarts(channels, laps, duration, mode = "auto") {
  const original = laps.map((l) => ({ ...l }));
  if (mode === "off")
    return {
      laps: original,
      mode,
      profile: null,
      crossings: [],
      note: "LD 원본 경계",
    };
  // Choose layout using the entire known completed lap, never venue metadata alone.
  let profileKey = mode;
  const scores = {};
  if (mode === "auto") {
    const lap = laps.find((l) => !l.partialStart && !l.partialEnd);
    const pts = lap ? gpsPoints(channels, lap.start, lap.end) : [];
    if (!pts.length)
      return {
        laps: original,
        mode,
        profile: null,
        crossings: [],
        note: "출발선 정렬 불가: 완료 랩 GPS 없음 · 원본 유지",
      };
    for (const [key, profile] of Object.entries(TRACK_PROFILES)) {
      const kx = 111319.49 * Math.cos((37.297 * Math.PI) / 180),
        distances = [];
      for (
        let i = 0;
        i < pts.length;
        i += Math.max(1, Math.floor(pts.length / 150))
      ) {
        let best = Infinity;
        const p = pts[i];
        for (let j = 0; j < profile.centerline.lat.length; j += 3) {
          best = Math.min(
            best,
            Math.hypot(
              (p.lon - profile.centerline.lon[j]) * kx,
              (p.lat - profile.centerline.lat[j]) * 111319.49,
            ),
          );
        }
        distances.push(best);
      }
      distances.sort((a, b) => a - b);
      scores[key] = distances[Math.floor(distances.length * 0.9)];
    }
    profileKey = Object.keys(scores).sort((a, b) => scores[a] - scores[b])[0];
    if (scores[profileKey] > 30)
      return {
        laps: original,
        mode,
        profile: null,
        crossings: [],
        scores,
        note: "출발선 정렬 불가: 용인 JSON 코스와 GPS 불일치 · 원본 유지",
      };
  }
  const profile = TRACK_PROFILES[profileKey];
  if (!profile)
    return {
      laps: original,
      mode,
      profile: null,
      crossings: [],
      note: "지원하지 않는 코스 · 원본 유지",
    };
  const crossings = detectStartCrossings(channels, profile, duration);
  const boundaries = [
    ...new Set(
      laps.flatMap((l) => [
        ...(!l.partialStart ? [l.start] : []),
        ...(!l.partialEnd ? [l.end] : []),
      ]),
    ),
  ].sort((a, b) => a - b);
  const mapping = new Map(),
    used = new Set();
  let previous = -Infinity;
  for (const boundary of boundaries) {
    const candidates = crossings
      .filter(
        (c) =>
          Math.abs(c.time - boundary) <= 20 &&
          c.time > previous &&
          !used.has(c.time),
      )
      .sort(
        (a, b) => Math.abs(a.time - boundary) - Math.abs(b.time - boundary),
      );
    if (candidates.length === 1) {
      mapping.set(boundary, candidates[0]);
      used.add(candidates[0].time);
      previous = candidates[0].time;
    }
  }
  const aligned = original.map((l) => {
    if (l.partialStart && l.partialEnd) {
      const end = mapping.get(l.end)?.time ?? l.end;
      return {
        ...l,
        end,
        duration: end - l.start,
        alignment: {
          status: "unavailable",
          reason: "출발이 기록되지 않은 구간",
        },
      };
    }
    const start = l.partialStart ? null : mapping.get(l.start),
      end = l.partialEnd ? null : mapping.get(l.end);
    if ((!l.partialStart && !start) || (!l.partialEnd && !end))
      return {
        ...l,
        alignment: {
          status: "unavailable",
          reason: "원본 경계 ±20초 안에 유일한 정상 출발선 통과 없음",
        },
      };
    const from = start?.time ?? l.start,
      to = end?.time ?? l.end;
    if (!(to > from))
      return {
        ...l,
        alignment: { status: "unavailable", reason: "통과 시간 순서 오류" },
      };
    return {
      ...l,
      start: from,
      end: to,
      duration: to - from,
      alignment: {
        status: "aligned",
        profile: profileKey,
        originalStart: l.start,
        originalEnd: l.end,
        startShift: from - l.start,
        endShift: to - l.end,
        startCrossing: start,
        endCrossing: end,
      },
    };
  });
  const count = aligned.filter(
    (l) =>
      !l.partialStart && !l.partialEnd && l.alignment?.status === "aligned",
  ).length;
  return {
    laps: aligned,
    mode,
    profile: profileKey,
    crossings,
    scores,
    note: `JSON ${profileKey === "long" ? "롱" : "숏"} 출발선 · Ground Speed 보간 · 완료 랩 ${count}개 정렬 (GPS·속도 지연은 미보정)`,
  };
}
