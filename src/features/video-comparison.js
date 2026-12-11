// 비교 랩의 코스 위치에 맞는 영상 시점을 찾고 두 영상의 재생을 맞춘다.

import { createVideoOverlay } from "./video-overlay.js";

// Never bridge missing GPS samples or extrapolate beyond the observed lap.
export function comparisonTime(rows, distance) {
  if (!Number.isFinite(distance)) return NaN;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i];
    if (!Number.isFinite(a.d) || !Number.isFinite(b.d) || b.d <= a.d || b.d - a.d > 50) continue;
    if (distance >= a.d && distance <= b.d)
      return a.t + ((b.t - a.t) * (distance - a.d)) / (b.d - a.d);
  }
  return NaN;
}
// Estimate the reference clock speed and correct small drift without decoding a new seek each frame.
export function comparisonPlaybackStep(previous, target, actual, now, playing, baseRate, source) {
  const error = target - actual,
    dt = previous ? (now - previous.now) / 1000 : 0;
  const changed = !previous || previous.source !== source;
  let rate = changed ? baseRate : previous.rate;
  if (playing && !changed && previous.playing && dt >= 0.025 && dt < 0.5) {
    const measured = (target - previous.target) / dt;
    if (measured >= 0.1 && measured <= 8) rate = 0.75 * rate + 0.25 * measured;
  }
  const seek = !playing
    ? Math.abs(error) > 0.015
    : !changed && Math.abs(error) <= 0.6
      ? false
      : Math.abs(error) > 0.015;
  return {
    seek,
    rate: Math.max(0.1, Math.min(8, rate)),
    playbackRate: Math.max(0.1, Math.min(8, rate + Math.max(-0.5, Math.min(0.5, error * 1.5)))),
    target,
    now,
    playing,
    source,
  };
}
export function createVideoComparison(api, sample) {
  const by = (id) => document.getElementById(id),
    video = by("compareTelemetryVideo");
  let chosen = ["Ground Speed"];
  const overlay = createVideoOverlay({
    host: by("compareVideoHud"),
    sample,
    temperatureRange: api.temperatureRange,
    storageKey: "ld-video-comparison-overlay-v1",
    chosen: () => chosen,
    onChosen: (names) => {
      chosen = names;
    },
  });
  if (overlay.savedChannels()) chosen = overlay.savedChannels();
  by("compareVideoParameters").onclick = () => overlay.openMenu();
  let mapFrame = null,
    clockState = null;
  let key = "",
    hash = "",
    record = null,
    request = 0,
    rows = [],
    cache = "",
    lastEntries = "",
    failed = false;
  function refresh() {
    const entries = api.entries(),
      signature = entries.map((e) => e.key).join("|");
    if (lastEntries !== signature) {
      lastEntries = signature;
      by("videoCompareLap").replaceChildren(
        ...entries.map((e) => {
          const o = document.createElement("option");
          o.value = e.key;
          o.textContent = api.label(e);
          return o;
        }),
      );
      if (!entries.some((e) => e.key === key)) key = entries[1]?.key || entries[0]?.key || "";
      by("videoCompareLap").value = key;
    }
    by("telemetryVideo").controls = by("videoCompareMode").value !== "compare";
    by("videoComparePane").hidden = by("videoCompareMode").value !== "compare";
    by("videoCompareSync").disabled = by("videoCompareMode").value !== "compare";
  }
  function unavailable(message) {
    clockState = null;
    video.pause();
    video.style.visibility = "hidden";
    by("compareVideoHud").style.visibility = "hidden";
    by("compareVideoMessage").textContent = message;
    by("compareVideoClock").textContent = message;
  }
  async function load(e) {
    const next = e?.session.analysisHash || "";
    if (next === hash) return;
    hash = next;
    record = null;
    failed = false;
    const token = ++request;
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (!next || !window.ldAnalysisFiles?.video) return;
    try {
      const value = await window.ldAnalysisFiles.video(next);
      if (token === request) {
        record = value;
        api.resync();
      }
    } catch {
      if (token === request) unavailable("비교 영상 연결 실패");
    }
  }
  function sync(current, currentTime) {
    refresh();
    mapFrame = null;
    if (by("videoCompareMode").value !== "compare") {
      video.pause();
      return;
    }
    const e = api.entries().find((e) => e.key === key),
      s = e && api.scope(e),
      primary = current && api.scope(current);
    if (!e || !current || !s || s.error || !primary || primary.error) {
      unavailable("왼쪽에서 비교할 랩을 체크하세요.");
      return;
    }
    load(e);
    let time = s.start + currentTime - primary.start;
    if (by("videoCompareSync").value === "distance") {
      if (api.course(e) !== api.course(current)) {
        unavailable("같은 코스끼리 위치 비교 가능 · 경과 시간 모드를 선택하세요.");
        return;
      }
      const signature = [key, s.start, s.end, e.session.data.channels.length, api.course(e)].join(
        ":",
      );
      if (cache !== signature) {
        cache = signature;
        rows = [];
        for (let t = s.start; t < s.end; t += 0.1) rows.push({ t, d: api.distance(e, t) });
        rows.push({ t: s.end, d: api.distance(e, s.end) });
      }
      time = comparisonTime(rows, api.distance(current, currentTime));
    }
    if (!Number.isFinite(time) || time < s.start || time > s.end) {
      unavailable("대응하는 코스 위치/선택 구간이 없습니다.");
      return;
    }
    mapFrame = {
      channels: e.session.data.channels,
      course: api.course(e),
      scope: s,
      time,
      valid: true,
      color: api.color(e),
      courseDistance: api.distance(e, time),
      markerRole: "B",
    };
    by("videoCompareLap").style.color = api.color(e);
    const clip = record?.clips?.find((c) => time >= c.ldStart && time < c.ldEnd);
    if (!clip) {
      unavailable("이 구간에 연결된 비교 영상 없음 · LD 유지");
      return;
    }
    const target = time - clip.ldOffset;
    if (video.getAttribute("src") !== clip.url) {
      failed = false;
      video.src = clip.url;
    }
    if (failed) {
      unavailable("비교 영상을 읽을 수 없습니다. 파일 경로·코덱을 확인하세요.");
      return;
    }
    video.style.visibility = "visible";
    by("compareVideoHud").style.visibility = "visible";
    by("compareVideoMessage").textContent = "";
    if (video.readyState >= 1) {
      if (target < 0 || target > video.duration) {
        unavailable("비교 영상 범위 밖");
        return;
      }
      const now = performance.now();
      // Ignore duplicate calls within the same rendering cycle when estimating speed.
      if (!clockState || !api.playing() || now - clockState.now >= 25) {
        const next = comparisonPlaybackStep(
          clockState,
          target,
          video.currentTime,
          now,
          api.playing(),
          api.rate(),
          clip.url + ":" + key + ":" + clip.ldOffset,
        );
        if (next.seek && !video.seeking) video.currentTime = target;
        if (Math.abs(video.playbackRate - next.playbackRate) > 0.025)
          video.playbackRate = next.playbackRate;
        clockState = next;
      }
      if (api.playing() && video.paused)
        video.play().catch(() => {
          by("compareVideoMessage").textContent = "재생바에서 재생을 눌러주세요.";
        });
      else if (!api.playing()) video.pause();
    }
    overlay.render({
      ...mapFrame,
      mapPeers: [
        {
          channels: current.session.data.channels,
          course: api.course(current),
          scope: primary,
          time: currentTime,
          valid: currentTime >= primary.start && currentTime <= primary.end,
          color: api.color(current),
          courseDistance: api.distance(current, currentTime),
          markerRole: "A",
        },
      ],
    });
    const d = api.distance(e, time);
    by("compareVideoClock").textContent =
      `랩 ${(time - e.lap.start).toFixed(2)} s · ${Number.isFinite(d) ? d.toFixed(1) + " m" : "위치 미검출"} · ${video.muted ? "음소거" : "볼륨 " + Math.round(video.volume * 100) + "%"}`;
  }
  by("videoCompareLap").onchange = () => {
    key = by("videoCompareLap").value;
    cache = "";
    api.resync();
  };
  by("videoCompareMode").onchange = by("videoCompareSync").onchange = () => {
    api.pause();
    api.resync();
  };
  video.onloadedmetadata = () => api.resync();
  video.onerror = () => {
    failed = true;
    unavailable("비교 영상 파일 경로·코덱을 확인하세요.");
  };
  return {
    refresh,
    sync,
    mapFrame: () => mapFrame,
    pause: () => video.pause(),
    snapshot: () => ({
      key,
      chosen,
      overlay: overlay.snapshot(),
      mode: by("videoCompareMode").value,
      sync: by("videoCompareSync").value,
    }),
    restore: (s) => {
      if (!s) return;
      chosen = Array.isArray(s.chosen) ? s.chosen : ["Ground Speed"];
      overlay.restore(s.overlay);
      key = s.key || "";
      lastEntries = "";
      by("videoCompareMode").value = s.mode === "compare" ? "compare" : "single";
      by("videoCompareSync").value = s.sync === "time" ? "time" : "distance";
      refresh();
    },
  };
}
