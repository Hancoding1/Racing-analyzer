export function recordedLapBoundaries(channels, duration) {
  const find = (name) =>
    channels.find((c) => c.name.toLowerCase() === name && !c.error && c.hz > 0);
  const completed = find("lap time"),
    running = find("running lap time"),
    number = find("lap number");
  if (
    !completed ||
    !running ||
    !number ||
    completed.unit !== "s" ||
    running.unit !== "s"
  )
    return null;
  const completions = [];
  let previous = completed.value(0);
  for (let i = 1; i < completed.count; i++) {
    const value = completed.value(i),
      event = i / completed.hz;
    if (value > 10 && value !== previous && Number.isFinite(value)) {
      const j = Math.ceil((event + 0.5) * running.hz);
      if (j < running.count) {
        const elapsed = running.value(j),
          end = j / running.hz - elapsed;
        const countIndex = Math.min(
          number.count - 1,
          Math.ceil((event + 1) * number.hz),
        );
        const count = number.value(countIndex),
          before = number.value(
            Math.max(0, Math.floor((event - 1) * number.hz)),
          );
        if (
          elapsed >= 0 &&
          elapsed < 2 &&
          Math.abs(end - event) < 1 &&
          Number.isInteger(count) &&
          count > before
        ) {
          const start = end - value,
            probe = Math.ceil((start + 1) * running.hz),
            probeValue =
              probe >= 0 && probe < running.count ? running.value(probe) : NaN;
          if (
            start >= 0 &&
            Number.isFinite(probeValue) &&
            Math.abs(probe / running.hz - probeValue - start) < 0.2
          )
            completions.push({
              start,
              end,
              recordedDuration: value,
              number: count,
            });
        }
      }
    }
    previous = value;
  }
  if (!completions.length) return null;
  const laps = [];
  let cursor = 0;
  for (const c of completions) {
    if (c.start < cursor - 0.2) continue;
    if (c.start > cursor + 0.2)
      laps.push({
        start: cursor,
        end: c.start,
        duration: c.start - cursor,
        number: null,
        partialStart: true,
        partialEnd: true,
        label: "미확인 주행 구간",
      });
    const start = Math.abs(cursor - c.start) < 0.2 ? cursor : c.start;
    laps.push({
      ...c,
      start,
      duration: c.end - start,
      partialStart: false,
      partialEnd: false,
    });
    cursor = c.end;
  }
  if (cursor < duration)
    laps.push({
      start: cursor,
      end: duration,
      duration: duration - cursor,
      number: null,
      partialStart: false,
      partialEnd: true,
      label: "마지막 미완료 구간",
    });
  return {
    laps: laps.map((l, id) => ({
      ...l,
      id,
      source: "완료 Lap Time + Running Lap Time 검증",
    })),
    duration,
    source: "완료 Lap Time + Running Lap Time 검증",
    note: "장비의 완료 랩 기록을 진행 타이머와 교차 확인했습니다. 타이머로 계산한 경계는 표본 시각/장비 지연에 따른 오차가 있을 수 있습니다.",
  };
}
