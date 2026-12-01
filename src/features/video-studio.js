import { createVideoAudio } from "./video-audio.js";
import { createVideoComparison } from "./video-comparison.js";
import { createVideoOverlay } from "./video-overlay.js";
export function recordedVideoSample(channel, time) {
  if (!channel || !(channel.hz > 0) || !Number.isFinite(time) || time < 0)
    return null;
  const index = Math.floor(time * channel.hz + 1e-9);
  if (index < 0 || index >= channel.count) return null;
  return { index, time: index / channel.hz, value: channel.value(index) };
}
export function createVideoStudio(api) {
  const by = (id) => document.getElementById(id),
    video = by("telemetryVideo"),
    panel = by("videoWindow"),
    hud = by("videoHud");
  let url = "",
    driving = false,
    seekingUntil = 0,
    chosen = [],
    chosenInitialized = false,
    entryKey = "",
    lastSignature = "",
    offset = 0;
  let autoHash = "",
    autoRecord = null,
    autoRequest = 0,
    manual = false,
    switching = false,
    autoClip = null;
  const overlay = createVideoOverlay({
    host: hud,
    temperatureRange: api.temperatureRange,
    sample: recordedVideoSample,
    chosen: () => chosen,
    onChosen: (names) => {
      chosen = names;
      chosenInitialized = true;
      by("videoChannels").dataset.signature = "";
    },
  });
  if (overlay.savedChannels()) {
    chosen = overlay.savedChannels();
    chosenInitialized = true;
  }
  const audio = createVideoAudio();
  const comparison = createVideoComparison({...api, resync: () => sync()}, recordedVideoSample);
  async function loadAutoVideo() {
    const hash = entry()?.session.analysisHash;
    if (!hash || manual || !window.ldAnalysisFiles?.video || hash === autoHash)
      return;
    autoHash = hash;
    autoRecord = null;
    autoClip = null;
    const request = ++autoRequest;
    switching = true;
    video.pause();
    video.removeAttribute("src");
    video.load();
    url = "";
    switching = false;
    try {
      const record = await window.ldAnalysisFiles.video(hash);
      if (request !== autoRequest) return;
      autoRecord = record;
      message(
        record?.clips.length
          ? `시간 대조 영상 ${new Set(record.clips.map((c) => c.path)).size}개 자동 연결 · 확인된 구간만 재생`
          : "자동 매칭 영상 없음 · 수동 영상 연결 가능",
      );
      sync();
    } catch (e) {
      if (request === autoRequest) message("영상 자동 연결 실패: " + e.message);
    }
  }
  function selectAutoClip(ldTime) {
    if (manual || !autoRecord) return true;
    const clip = autoRecord.clips.find(
      (c) => ldTime >= c.ldStart && ldTime < c.ldEnd,
    );
    if (!clip) {
      switching = true;
      video.pause();
      switching = false;
      by("videoOutOfRange").hidden = false;
      message("현재 LD 구간에는 검증된 영상이 없습니다.");
      return false;
    }
    if (autoClip !== clip) {
      autoClip = clip;
      offset = clip.ldOffset;
      by("videoOffset").value = offset.toFixed(3);
      driving = false;
      switching = true;
      if (url !== clip.url) {
        video.pause();
        url = clip.url;
        video.src = url;
      }
      switching = false;
      by("videoName").textContent =
        clip.path.split(/[\\/]/).at(-1) +
        (clip.chapterCount
          ? ` · 연속 영상 ${clip.chapter}/${clip.chapterCount}`
          : "");
      message(
        clip.source === "gopro-imu" || clip.source === "gopro-pattern"
          ? `GoPro ↔ LD 횡·종가속 패턴 동기화 · ${clip.recordingGroup} 묶음 · ${clip.chapter}/${clip.chapterCount}`
          : clip.source === "dji-ld-imu"
            ? "DJI ↔ LD 횡·종가속 패턴 동기화 · 확인된 구간만 재생"
            : clip.source === "dji-rtk"
              ? "DJI 회전 데이터 ↔ RTK 자이로 · LD GPS 시간 동기화 (프레임 정밀도 미보증)"
              : "GPS 시간 + 주행 궤적 자동 동기화 · 구간별 연결",
      );
    }
    return true;
  }
  const entry = () => api.entries().find((e) => e.key === entryKey);
  const scope = () => {
    const e = entry();
    return e ? api.scope(e) : null;
  };
  const message = (text) => {
    by("videoMessage").textContent = text;
  };
  function refresh() {
    const entries = api.entries(),
      signature = entries.map((e) => e.key).join("|");
    if (signature !== lastSignature) {
      lastSignature = signature;
      const select = by("videoLap");
      select.replaceChildren();
      for (const e of entries) {
        const o = document.createElement("option");
        o.value = e.key;
        o.textContent = api.label(e);
        select.append(o);
      }
      if (!entries.some((e) => e.key === entryKey))
        entryKey = entries[0]?.key || "";
      select.value = entryKey;
    }
    const channels =
      entry()?.session.data.channels.filter((c) => !c.error && c.hz > 0) || [];
    const list = by("videoChannels");
    const sig = entryKey + ":" + channels.length;
    if (list.dataset.signature !== sig) {
      list.dataset.signature = sig;
      list.replaceChildren();
      if (!chosenInitialized && channels.length) {
        chosenInitialized = true;
        chosen = channels
          .filter((c) =>
            /^(RPM|Engine RPM|Ground Speed|Throttle Pos|Steering Angle|Steering Wheel Angle)$/i.test(
              c.name,
            ),
          )
          .slice(0, 4)
          .map((c) => c.name);
      }
      for (const c of channels) {
        const label = document.createElement("label"),
          check = document.createElement("input");
        check.type = "checkbox";
        check.checked = chosen.includes(c.name);
        check.onchange = () => {
          chosen = check.checked
            ? [...new Set([...chosen, c.name])]
            : chosen.filter((n) => n !== c.name);
          renderHud();
        };
        label.append(
          check,
          document.createTextNode(c.name + " [" + (c.unit || "—") + "]"),
        );
        list.append(label);
      }
    }
    loadAutoVideo();
    comparison.refresh();
    renderHud();
  }
  let lastHudPaint = -Infinity;
  function renderHud() {
    const now=performance.now();
    if(api.playing() && now-lastHudPaint<33) return;
    lastHudPaint=now;
    const e = entry(),
      s = scope(),
      time =
        by("videoCompareMode").value !== "compare" && url && (!autoRecord || autoClip)
          ? video.currentTime + offset
          : (s?.start || 0) + api.time();
    comparison.sync(e, (s?.start || 0) + api.time());
    if (e) by("videoLap").style.color = api.color(e);
    overlay.render({
      color: e ? api.color(e) : "#ff7043", markerRole: "A",
      courseDistance: e ? api.distance(e,time) : NaN,
      mapPeers: comparison.mapFrame() ? [comparison.mapFrame()] : [],
      channels: e?.session.data.channels || [],
      course: e?.session.course || e?.session.startAlignment?.profile || "long",
      scope: s,
      time,
      valid: !!(s && !s.error && time >= s.start && time < s.end),
    });
    const hasVideo = !!url && (!autoRecord || !!autoClip);
    video.style.visibility = hasVideo ? "visible" : "hidden";
    by("videoClock").textContent = hasVideo
      ? `영상 ${video.currentTime.toFixed(3)} s · LD ${time.toFixed(3)} s`
      : `LD ${time.toFixed(3)} s · 영상 미연결 (LD 데이터 유지)`;
    by("videoOutOfRange").hidden =
      !hasVideo || !!(s && !s.error && time >= s.start && time < s.end);
  }
  function sync() {
    refresh();
    if (by("videoCompareMode").value === "compare") driving = false;
    const s = scope();
    if (!s || s.error) return;
    if (!selectAutoClip(s.start + api.time())) {
      autoClip = null;
      renderHud();
      return;
    }
    if (!url || driving || video.readyState < 1) return;
    const target = s.start + api.time() - offset;
    if (target < 0 || target > video.duration) {
      video.pause();
      by("videoOutOfRange").hidden = false;
      return;
    }
    if (Math.abs(video.currentTime - target) > (api.playing() ? 0.18 : 0.015)) {
      seekingUntil = performance.now() + 400;
      video.currentTime = target;
    }
    if (api.playing()) {
      video.playbackRate = api.rate();
      if (video.paused)
        video.play().catch(() => message("영상 재생 버튼을 눌러 재생하세요."));
    } else video.pause();
    renderHud();
  }
  by("videoFile").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    manual = true;
    autoRequest++;
    autoRecord = null;
    autoClip = null;
    video.pause();
    driving = false;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(file);
    video.src = url;
    by("videoName").textContent = file.name;
    message(
      "로컬 영상 · 영상 0초의 LD 시간을 맞춰주세요. 영상 파일은 작업 저장에 포함되지 않습니다.",
    );
    e.target.value = "";
  };
  video.onerror = () =>
    message(
      "이 영상 형식/코덱을 재생할 수 없습니다. MP4(H.264) 또는 WebM 파일을 사용하세요.",
    );
  video.onloadedmetadata = () => {
    sync();
    renderHud();
  };
  let hudFrame = 0;
  function tickHud() {
    hudFrame = 0;
    renderHud();
    if (!video.paused && !video.ended)
      hudFrame = requestAnimationFrame(tickHud);
  }
  video.onplay = () => {
    if (!hudFrame) hudFrame = requestAnimationFrame(tickHud);
    if (!api.playing()) {
      driving = true;
      api.pause();
    }
  };
  video.onpause = () => {
    if (hudFrame) cancelAnimationFrame(hudFrame);
    hudFrame = 0;
    renderHud();
    if (switching || (!manual && autoRecord)) return;
    driving = false;
    if (api.playing()) api.pause();
  };
  video.ontimeupdate = () => {
    renderHud();
    if (!driving) return;
    const s = scope(),
      time = video.currentTime + offset;
    if (s && !s.error && time >= s.start && time < s.end)
      api.seek(time - s.start);
  };
  video.onseeked = () => {
    if (!manual && autoRecord) {
      renderHud();
      return;
    }
    renderHud();
    if (performance.now() < seekingUntil || api.playing()) return;
    const s = scope(),
      time = video.currentTime + offset;
    if (s && !s.error && time >= s.start && time < s.end)
      api.seek(time - s.start);
  };
  by("videoLap").onchange = () => {
    manual = false;
    autoHash = "";
    entryKey = by("videoLap").value;
    lastSignature = "";
    refresh();
    sync();
  };
  by("videoOffset").onchange = () => {
    manual = true;
    autoRecord = null;
    offset = Number(by("videoOffset").value) || 0;
    sync();
  };
  by("videoAlignNow").onclick = () => {
    const s = scope();
    if (!s || s.error) {
      message("왼쪽에서 영상에 해당하는 랩을 체크하세요.");
      return;
    }
    manual = true;
    autoRecord = null;
    offset = s.start + api.time() - video.currentTime;
    by("videoOffset").value = offset.toFixed(6);
    renderHud();
    message("현재 영상 프레임을 현재 데이터 커서에 맞췄습니다.");
  };
  by("videoMaximize").onclick = () => panel.classList.toggle("is-maximized");
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") panel.classList.remove("is-maximized");
  });
  function detachedFrame() {
    const pane = (videoId, hudId, clockId, selectId) => {
      const v=by(videoId), host=by(hudId), clone=host.cloneNode(true);
      const originals=[...host.querySelectorAll("canvas")];
      clone.querySelectorAll("canvas").forEach((c,i)=>{
        const img=document.createElement("img"); img.src=originals[i].toDataURL();
        img.style.cssText=c.style.cssText; img.width=c.width;img.height=c.height;c.replaceWith(img);
      });
      return {src:v.getAttribute("src")||"",time:v.currentTime,rate:v.playbackRate,
        playing:!v.paused,visible:v.style.visibility!=="hidden",hudVisible:host.style.visibility!=="hidden",
        hud:clone.innerHTML,width:host.clientWidth,height:host.clientHeight,
        clock:by(clockId).textContent,color:by(selectId).style.color};
    };
    const options=[...by("videoLap").options].map(o=>({value:o.value,label:o.textContent}));
    return {options,current:entryKey,compare:by("videoCompareLap").value,sync:by("videoCompareSync").value,
      audio:audio.snapshot(),panes:[pane("telemetryVideo","videoHud","videoClock","videoLap"),pane("compareTelemetryVideo","compareVideoHud","compareVideoClock","videoCompareLap")],
      message:by("compareVideoMessage").textContent};
  }
  return {
    detachedFrame,
    refresh,
    sync,
    pause: () => {
      comparison.pause();
      if (!driving) video.pause();
    },
    stop: () => {
      comparison.pause();
      video.pause();
      driving = false;
    },
    snapshot: () => ({ entryKey, chosen, offset, overlay: overlay.snapshot(), comparison: comparison.snapshot(), audio: audio.snapshot() }),
    restore: (s) => {
      if (!s) return;
      overlay.restore(s.overlay);
      if (s.audio) audio.restore(s.audio);
      comparison.restore(s.comparison);
      entryKey = s.entryKey || "";
      chosen = s.chosen || [];
      chosenInitialized = true;
      offset = Number(s.offset) || 0;
      by("videoOffset").value = offset;
      lastSignature = "";
      refresh();
      message("저장된 영상 설정을 복원했습니다. 영상 파일은 다시 선택하세요.");
    },
  };
}
