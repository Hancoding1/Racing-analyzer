import { recordedLapBoundaries } from "./recorded-laps.js";
const normalize = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
export function sessionDuration(channels) {
  return channels.reduce(
    (max, c) => (!c.error && c.hz > 0 ? Math.max(max, c.count / c.hz) : max),
    0,
  );
}
export function makeLaps(
  boundaries,
  duration,
  source = "수동",
  firstNumber = null,
) {
  if (boundaries.length > 10000)
    throw Error("랩 경계는 최대 10,000개까지 지원합니다.");
  if (!Number.isFinite(duration) || duration <= 0)
    throw Error("시간 정보가 있는 채널이 없습니다.");
  if (
    boundaries.some((t) => !Number.isFinite(t) || t < 0 || t > duration + 1e-7)
  )
    throw Error("랩 경계는 세션 시간 범위 안이어야 합니다.");
  const marks = [...new Set(boundaries.map((t) => Math.min(t, duration)))].sort(
    (a, b) => a - b,
  );
  const points = [...new Set([0, ...marks, duration])].sort((a, b) => a - b);
  const markSet = new Set(marks);
  return points.slice(0, -1).map((start, i) => ({
    id: i,
    start,
    end: points[i + 1],
    duration: points[i + 1] - start,
    number: firstNumber === null ? i + 1 : firstNumber + i,
    partialStart: !markSet.has(start),
    partialEnd: !markSet.has(points[i + 1]),
    source,
  }));
}
export function parseManualBoundaries(text, duration) {
  const tokens = text
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (!tokens.length)
    throw Error("경계 시간을 초 단위로 입력하세요. 예: 0, 92.4, 184.8");
  const marks = tokens.map(Number);
  if (
    marks.some(
      (t, i) =>
        !Number.isFinite(t) ||
        t < 0 ||
        t > duration ||
        (i > 0 && t <= marks[i - 1]),
    )
  )
    throw Error("경계는 세션 범위 내의 초를 오름차순으로 입력하세요.");
  return makeLaps(marks, duration, "수동 경계");
}
export async function detectLaps(channels, shouldCancel = () => false) {
  const duration = sessionDuration(channels);
  if (shouldCancel()) return null;
  const recorded = recordedLapBoundaries(channels, duration);
  if (recorded) return recorded;
  const names = {
    number: [
      "lap",
      "lapnumber",
      "lapcount",
      "currentlap",
      "currentlapnumber",
      "completedlaps",
    ],
    timer: ["laptime", "currentlaptime", "lapelapsedtime"],
  };
  const candidates = channels.filter(
    (c) => !c.error && c.hz > 0 && c.count > 1,
  );
  for (const kind of ["number", "timer"])
    for (const c of candidates.filter((c) =>
      names[kind].includes(normalize(c.name)),
    )) {
      const unit = normalize(c.unit);
      if (
        kind === "timer" &&
        !["s", "sec", "seconds", "ms", "millisecond", "milliseconds"].includes(
          unit,
        )
      )
        continue;
      const factor =
        kind === "timer" && ["ms", "millisecond", "milliseconds"].includes(unit)
          ? 0.001
          : 1;
      let previous = c.value(0) * factor,
        first = previous,
        valid = Number.isFinite(previous),
        marks = [];
      if (kind === "number" && (!Number.isInteger(first) || first < 0))
        valid = false;
      for (let start = 1; valid && start < c.count; start += 100000) {
        if (shouldCancel()) return null;
        for (let i = start; i < Math.min(start + 100000, c.count); i++) {
          const value = c.value(i) * factor;
          if (!Number.isFinite(value)) {
            valid = false;
            break;
          }
          if (kind === "number") {
            if (
              !Number.isInteger(value) ||
              value < previous ||
              value > previous + 1
            ) {
              valid = false;
              break;
            }
            if (value !== previous) {
              const check = Math.min(
                c.count - 1,
                i + Math.max(1, Math.round(c.hz * 0.2)),
              );
              if (c.value(check) !== value) {
                valid = false;
                break;
              }
              marks.push(i / c.hz);
            }
          } else if (value < previous - 0.5) {
            if (previous < 10 || value < 0 || value > 2) {
              valid = false;
              break;
            }
            const check = Math.min(
                c.count - 1,
                i + Math.max(1, Math.round(c.hz * 0.5)),
              ),
              next = c.value(check) * factor;
            if (!Number.isFinite(next) || next < value || next > value + 1.5) {
              valid = false;
              break;
            }
            marks.push(i / c.hz);
          }
          previous = value;
          if (marks.length > 10000) {
            valid = false;
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 0));
      }
      if (valid && marks.length) {
        const source =
          kind === "number" ? `${c.name} 변화` : `${c.name} 초기화 · 추정`;
        const firstNumber =
          kind === "number"
            ? normalize(c.name) === "completedlaps"
              ? first + 1
              : first
            : null;
        return {
          laps: makeLaps(marks, duration, source, firstNumber),
          duration,
          source,
          note:
            kind === "number"
              ? "처음·마지막 구간은 완주 여부를 확인할 수 없습니다."
              : "랩 시간 초기화로 추정했습니다. 세션 재시작도 경계로 잡힐 수 있으므로 확인하세요.",
        };
      }
    }
  return {
    laps: [],
    duration,
    source: "자동 구분 불가",
    note: "랩 채널이 없거나 값이 불명확합니다. LDX 마커 또는 수동 경계를 사용하세요.",
  };
}
export function sampleRange(channel, start, end) {
  if (!channel.hz || end <= start) return { from: 0, to: 0, count: 0 };
  const from = Math.min(
    channel.count,
    Math.max(0, Math.ceil(start * channel.hz - 1e-7)),
  );
  const to = Math.min(
    channel.count,
    Math.max(from, Math.ceil(end * channel.hz - 1e-7)),
  );
  return { from, to, count: to - from };
}
export function sliceChannel(channel, start, end) {
  const r = sampleRange(channel, start, end);
  return {
    ...channel,
    count: r.count,
    offset: r.from,
    raw: (i) => channel.raw(r.from + i),
    value: (i) => channel.value(r.from + i),
  };
}
