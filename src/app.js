import { VIDEO_CATALOG } from "./features/video-catalog.js";
import { gpsPoints } from "./features/sections.js";
import {
  createRTKPanel,
  parseRTKCSV,
  estimateRTKOffset,
  rtkSlice,
  rtkTelemetrySlice,
  attachRTKChannels,
  alignRTKClockSegments,
} from "./features/rtk.js";
let mapPreferences = { source: "gps", color: "lap" };
try {
  const saved = JSON.parse(
    localStorage.getItem("ld-map-preferences-v1") || "null",
  );
  if (["gps", "rtk", "both"].includes(saved?.source))
    mapPreferences.source = saved.source;
  if (["lap", "speed", "brake"].includes(saved?.color))
    mapPreferences.color = saved.color;
} catch {}
function saveMapPreferences() {
  try {
    localStorage.setItem(
      "ld-map-preferences-v1",
      JSON.stringify(mapPreferences),
    );
  } catch {}
}
let rtkPanel = null;
import { createRunConditions } from "./features/run-conditions.js";
let runConditions = null;
import { fileSettingStore, ldFingerprint } from "./features/file-settings.js";
let analysisApplying = false;
const analysisWrites = new Map();
import { createTyreDistribution } from "./features/tyre-distribution.js";
let tyreDistribution = null;
import { courseDistanceModel } from "./features/course-distance.js";
import { createTyreView, tyreChannels } from "./features/tyre-view.js";
let tyreView = null;
let videoDetached = false;
import {
  courseSectionProfile,
  LONG_SECTION_IDS,
  SHORT_SECTION_IDS,
} from "./features/sections-config.js";
import { createVideoStudio } from "./features/video-studio.js";
import { TRACK_PROFILES } from "./features/track-profiles.js";
let videoStudio = null;
import {
  alignLapStarts,
  trackStartGeometry,
} from "./features/start-alignment.js";
import { distanceModel, sectionMetrics } from "./features/analysis.js";
import { workspaceStore } from "./features/session-store.js";
import { nearestXY, nearestTime } from "./features/inspection.js";
import { paintPlayback, sampleAt } from "./features/playback.js";
import { drawXY } from "./features/xy-chart.js";
import { SETTINGS } from "./config.js";
import { parseLD } from "./features/ld-parser.js";
import {
  detectLaps,
  sessionDuration,
  makeLaps,
  parseManualBoundaries,
  sliceChannel,
} from "./features/laps.js";
import { readLDXGroups } from "./features/ldx.js";
import { formatNumber as fmt, formatLapTime } from "./format.js";
import { createDemoData } from "./features/demo.js";
import { buildRangeCSV, downloadCSV } from "./features/csv-export.js";
import { analyzeSections } from "./features/sections.js";
import { SECTION_PROFILE } from "./features/sections-config.js";
import { drawTrackMap, configureSatellite } from "./features/track-map.js";
import { attachWorkspace } from "./features/workspace.js";
import { drawOverlay, paintCursor } from "./features/overlay-chart.js";

const $ = (id) => document.getElementById(id),
  el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
const playback = {
  playing: false,
  time: 0,
  max: 0,
  last: 0,
  frame: 0,
  visible: false,
};
const state = {
  comparisonOrder: [],
  autoLayout: true,
  sessions: [],
  focus: null,
  lap: null,
  channel: null,
  videoDocked: false,
  videoRow: 1,
  videoBefore: null,
  gpsCourse: "long",
  section: -1,
  sectionEnd: -1,
  sectionAnchor: -1,
  graphs: [],
  active: null,
  page: 0,
  graphPage: 0,
  graphTabs: [{ id: 1, name: "그래프 1" }],
  graphTab: 1,
  mapRow: 1,
  mapBefore: null,
  reference: "",
};
let nextSession = 1,
  nextGraph = 1,
  nextTrace = 1,
  loading = false,
  detectEpoch = 0,
  ldxEpoch = 0,
  groups = [],
  savedLayout = [];
try {
  const list = JSON.parse(
    localStorage.getItem("ld-workspace-layout-v1") || "[]",
  );
  if (Array.isArray(list))
    savedLayout = list.filter((p) =>
      ["x", "y", "w", "h"].every((k) => Number.isFinite(p[k])),
    );
} catch {}
function status(message, error = false) {
  $("status").textContent = message;
  $("status").className = error ? "error" : "";
}
const dailySetupKey = "ld-daily-chassis-v1";
let dailySetups = {};
try {
  const stored = JSON.parse(localStorage.getItem(dailySetupKey) || "{}");
  if (stored && typeof stored === "object" && !Array.isArray(stored))
    dailySetups = stored;
} catch {}
function setupDate(session) {
  return session.name.match(/^(\d{8})/)?.[1] || null;
}
function sharedSetupField(field) {
  return (
    /^(FL|FR|RL|RR)_(camber|toe|spring)$/.test(field) || field === "springUnit"
  );
}
function applyDailySetup(session) {
  if (session.analysisSettings?.chassisOverride) return;
  const shared = dailySetups[setupDate(session)];
  if (!shared) return;
  const fields = Object.fromEntries(
    Object.entries(shared).filter(([k]) => sharedSetupField(k)),
  );
  session.analysisSettings ||= {};
  session.analysisSettings.conditions = {
    ...(session.analysisSettings.conditions || {}),
    ...fields,
  };
}
function shareDailySetup(session, field) {
  const date = setupDate(session);
  if (
    !date ||
    session.analysisSettings?.chassisOverride ||
    !sharedSetupField(field)
  )
    return;
  const conditions = session.analysisSettings.conditions;
  const shared = dailySetups[date] || {};
  // Seed existing non-empty chassis values; only explicit edits clear a value.
  for (const [key, value] of Object.entries(conditions))
    if (
      sharedSetupField(key) &&
      !(key in shared) &&
      value !== null &&
      value !== ""
    )
      shared[key] = value;
  shared[field] = conditions[field];
  dailySetups[date] = shared;
  try {
    localStorage.setItem(dailySetupKey, JSON.stringify(dailySetups));
  } catch {
    status("날짜별 셋업 저장 실패", true);
  }
  for (const item of state.sessions)
    if (setupDate(item) === date) applyDailySetup(item);
}

let lapUseSerial = 0;
let libraryTimer;
let restoringLibrary = false;
let libraryRestoreTask = Promise.resolve();
const pendingSessionLoads = new Map();
function sessionMetadata(session) {
  return {
    meta: session.data.meta,
    channels: session.data.channels.map((c) =>
      Object.fromEntries(
        Object.entries(c).filter(
          ([, v]) =>
            v === null || ["string", "number", "boolean"].includes(typeof v),
        ),
      ),
    ),
  };
}
function metadataData(metadata) {
  return {
    meta: metadata.meta,
    channels: metadata.channels.map((c) => ({
      ...c,
      raw: () => NaN,
      value: () => NaN,
    })),
  };
}
function sessionRecord(session) {
  return {
    id: session.id,
    name: session.name,
    bytes: session.bytes,
    sourcePath: session.sourcePath,
    analysisHash: session.analysisHash,
    analysisSettings: session.analysisSettings,
    metadata: sessionMetadata(session),
    duration: session.duration,
    laps: session.laps,
    rawLaps: session.rawLaps,
    alignmentMode: session.alignmentMode,
    course: session.course,
    source: session.source,
    note: session.note,
    collapsed: session.collapsed,
    selected: [...session.selected],
  };
}
function protectedSessionIds() {
  const ids = new Set(
    state.sessions
      .filter((s) => s.selected.size || s.id === state.focus)
      .map((s) => s.id),
  );
  for (const key of tyreDistribution?.snapshot().selected || [])
    ids.add(Number(key.split(":")[0]));
  return ids;
}
function unloadSession(session) {
  if (
    session.resident === false ||
    pendingSessionLoads.has(session.id) ||
    !(session.sourcePath || session.sourceFile)
  )
    return false;
  const metadata = sessionMetadata(session);
  session.data.release?.();
  session.data = metadataData(metadata);
  session.buffer = null;
  session.sections.clear();
  session.distances = new Map();
  session.resident = false;
  session.loadError = "";
  return true;
}
function sweepSessionMemory() {
  const pinned = protectedSessionIds();
  let bytes = state.sessions.reduce(
    (sum, s) => sum + (s.resident === false ? 0 : s.bytes),
    0,
  );
  for (const session of [...state.sessions].sort(
    (a, b) => (a.lastUse || 0) - (b.lastUse || 0),
  )) {
    if (pinned.has(session.id)) continue;
    if (lapUseSerial - (session.lastUse || 0) >= 20 || bytes > 1024 ** 3) {
      if (unloadSession(session)) bytes -= session.bytes;
    }
  }
}
function recordLapUse(session) {
  lapUseSerial++;
  session.lastUse = lapUseSerial;
  for (const s of state.sessions)
    if (protectedSessionIds().has(s.id)) s.lastUse = lapUseSerial;
  sweepSessionMemory();
}
async function autoLoadRTK(session) {
  if (session.analysisSettings?.rtk?.points?.length) {
    attachRTKChannels(session);
    if (
      session.analysisSettings.rtk.telemetry &&
      (!session.analysisSettings.rtk.automatic ||
        session.analysisSettings.rtk.clockSegments)
    )
      return;
  }
  if (
    session.analysisSettings?.rtkDisabled ||
    !window.ldAnalysisFiles?.rtk ||
    !session.analysisToken
  )
    return;
  try {
    const csv = await window.ldAnalysisFiles.rtk(session.analysisToken);
    if (!csv) {
      session.rtkStatus = "같은 날짜 RTK CSV 없음 · LD GPS 사용";
      return;
    }
    status(session.name + " · RTK 시간 동기화 중…");
    await new Promise((r) => setTimeout(r, 20));
    let data = parseRTKCSV(csv.text);
    const saved = session.analysisSettings?.rtk;
    const verified =
      (!saved || saved.automatic) && window.ldAnalysisFiles.video
        ? (await window.ldAnalysisFiles.video(session.analysisHash))?.rtkSync
        : null;
    if (
      verified?.segments?.length &&
      verified.base === data.base &&
      verified.path.replace(/\\/g, "/").toLowerCase() ===
        csv.path.replace(/\\/g, "/").toLowerCase()
    ) {
      data = alignRTKClockSegments(data, verified.segments);
      session.analysisSettings = {
        ...session.analysisSettings,
        rtk: {
          file: csv.name,
          path: csv.path,
          offset: 0,
          base: data.base,
          points: rtkSlice(data, 0, session.duration),
          telemetry: rtkTelemetrySlice(data, 0, session.duration),
          automatic: true,
          clockSegments: verified.segments,
        },
      };
      session.rtkStatus = "RTK · LD · DJI 공통 시간 동기화";
      attachRTKChannels(session);
      applyStartAlignment(
        session,
        session.alignmentMode || "auto",
        session.rawLaps,
      );
      return;
    }
    if (saved?.points?.length) {
      if (csv.name !== saved.file || data.base !== saved.base) {
        session.rtkStatus =
          "RTK 추가 채널: 기존 연결 CSV와 달라 수동 재연결 필요";
        return;
      }
      saved.telemetry = rtkTelemetrySlice(data, saved.offset, session.duration);
      attachRTKChannels(session);
      return;
    }
    const match = estimateRTKOffset(
      data.rows,
      gpsPoints([...session.data.channels], 0, session.duration),
    );
    if (match.error > 5 || match.coverage < 0.3)
      throw Error("자동 동기화 불확실 · 별도 GPS-RTK 연결에서 확인하세요");
    const points = rtkSlice(data, match.offset, session.duration);
    if (points.length < 20) throw Error("유효한 RTK fixed 좌표 부족");
    session.analysisSettings = {
      ...session.analysisSettings,
      rtk: {
        file: csv.name,
        path: csv.path,
        offset: match.offset,
        base: data.base,
        points,
        automatic: true,
        telemetry: rtkTelemetrySlice(data, match.offset, session.duration),
      },
    };
    session.rtkStatus = `RTK 자동 연결 · ${csv.name} · 위치차 ${match.error.toFixed(2)} m`;
    attachRTKChannels(session);
    applyStartAlignment(
      session,
      session.alignmentMode || "auto",
      session.rawLaps,
    );
  } catch (e) {
    session.rtkStatus = "RTK 미적용 · " + e.message;
  }
}
async function ensureSessionLoaded(session, suppliedBuffer = null) {
  if (!session) return false;
  if (session.resident !== false) return true;
  if (pendingSessionLoads.has(session.id))
    return pendingSessionLoads.get(session.id);
  const task = (async () => {
    await Promise.resolve();
    session.loadError = "";
    status(session.name + " · 원본 데이터를 불러오는 중…");
    try {
      let buffer;
      if (suppliedBuffer) {
        if ((await ldFingerprint(suppliedBuffer)) !== session.analysisHash)
          throw Error("파일 내용이 등록 당시와 다릅니다.");
        buffer = suppliedBuffer;
      } else if (session.sourcePath && window.ldAnalysisFiles?.read) {
        const result = await window.ldAnalysisFiles.read(
          session.sourcePath,
          session.analysisHash,
        );
        const bytes = new Uint8Array(result.data);
        buffer = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        );
        session.analysisToken = result.token;
      } else if (session.sourceFile) {
        buffer = await session.sourceFile.arrayBuffer();
        if ((await ldFingerprint(buffer)) !== session.analysisHash)
          throw Error("파일 내용이 등록 당시와 다릅니다.");
      } else throw Error("원본 파일을 다시 연결하세요.");
      const parsed = parseLD(buffer);
      const settings = session.analysisSettings || {};
      if (settings.rtk?.points?.length)
        parsed.channels.rtkPoints = settings.rtk.points;
      const speed = parsed.channels.find((c) => c.name === "Ground Speed");
      if (speed && !speed.unit)
        speed.unit = settings.groundSpeedUnit || settings.rtk?.speedUnit || "";
      session.data = parsed;
      session.buffer = buffer;
      session.sections.clear();
      session.distances = new Map();
      session.resident = true;
      await autoLoadRTK(session);
      session.lastUse = lapUseSerial;
      status(session.name + " · 데이터 불러옴");
      return true;
    } catch (e) {
      session.loadError = "파일 다시 연결 필요";
      status(session.name + " · " + e.message, true);
      return false;
    } finally {
      pendingSessionLoads.delete(session.id);
    }
  })();
  pendingSessionLoads.set(session.id, task);
  return task;
}
function scheduleLibrarySave() {
  if (restoringLibrary || !window.ldAnalysisFiles) return;
  clearTimeout(libraryTimer);
  libraryTimer = setTimeout(() => {
    const records = state.sessions
      .filter((s) => s.sourcePath && s.analysisReady)
      .map(sessionRecord);
    fileSettingStore("save", "session-library-v1", {
      records,
      collapsedDates: [...collapsedSessionDates],
    }).catch((e) => status("파일 목록 저장 실패: " + e.message, true));
  }, 400);
}
async function restoreSessionLibrary() {
  if (!window.ldAnalysisFiles || state.sessions.length || loading) return;
  restoringLibrary = true;
  try {
    const saved = await fileSettingStore("load", "session-library-v1");
    if (!saved?.records?.length || state.sessions.length || loading) return;
    const restored = [];
    for (const r of saved.records) {
      let local = null;
      try {
        local = await fileSettingStore("load", r.analysisHash);
      } catch {}
      restored.push({
        ...r,
        analysisSettings: local?.settings || r.analysisSettings || {},
        data: metadataData(r.metadata),
        buffer: null,
        selected: new Set(r.selected || []),
        sections: new Map(),
        resident: false,
        analysisReady: true,
        lastUse: 0,
      });
    }
    if (state.sessions.length || loading) return;
    restored.forEach(applyDailySetup);
    state.sessions = restored.sort(compareSessionFiles);
    tyreDistribution?.restore({
      selected: restored.flatMap((s) =>
        (s.analysisSettings.distributionLaps || []).map(
          (id) => `${s.id}:${id}`,
        ),
      ),
      file: String(restored[0]?.id || ""),
      axis: restored[0]?.analysisSettings.distribution?.axis || "distance",
      chosen: restored[0]?.analysisSettings.distribution?.chosen || {},
      bandLow: restored[0]?.analysisSettings.distribution?.bandLow,
      bandHigh: restored[0]?.analysisSettings.distribution?.bandHigh,
      lightBandLow: restored[0]?.analysisSettings.distribution?.lightBandLow,
      lightBandHigh: restored[0]?.analysisSettings.distribution?.lightBandHigh,
    });
    nextSession = Math.max(0, ...state.sessions.map((s) => s.id)) + 1;
    for (const date of saved.collapsedDates || [])
      collapsedSessionDates.add(date);
    refreshSessions();
    renderFocus();
    for (const s of state.sessions)
      if (s.selected.size) await ensureSessionLoaded(s);
    const active = state.sessions.find(
      (s) => s.selected.size && s.resident !== false,
    );
    if (active) await setFocus(active);
    syncComparison();
    renderFocus();
    status("파일 목록 복원 · 랩을 선택하면 원본을 자동으로 읽습니다.");
  } catch (e) {
    status("파일 목록 복원 실패: " + e.message, true);
  } finally {
    restoringLibrary = false;
  }
}
async function reconnectSession(session) {
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".ld";
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    try {
      if (file.size > SETTINGS.maxFileSizeMB * 1024 ** 2)
        throw Error("한 파일은 512 MB까지 연결할 수 있습니다.");
      const buffer = await file.arrayBuffer();
      if ((await ldFingerprint(buffer)) !== session.analysisHash)
        throw Error(
          "등록한 LD와 내용이 다른 파일입니다. 원래 파일을 선택하세요.",
        );
      if (window.ldAnalysisFiles) {
        const info = await window.ldAnalysisFiles.open(file);
        if (info.hash !== session.analysisHash)
          throw Error("파일 내용이 바뀌었습니다. 다시 연결하세요.");
        session.sourcePath = info.path;
        session.analysisToken = info.token;
      } else session.sourceFile = file;
      session.analysisSignature = null;
      if (await ensureSessionLoaded(session)) {
        await setFocus(session);
        syncComparison();
        renderFocus();
        scheduleLibrarySave();
      }
    } catch (e) {
      status(e.message, true);
    }
  };
  picker.click();
}

const currentSession = () => state.sessions.find((s) => s.id === state.focus);
function getLap(session, id) {
  return id === null
    ? {
        start: 0,
        end: session.duration,
        duration: session.duration,
        number: null,
        label: "전체 세션",
        partialStart: true,
        partialEnd: true,
      }
    : session.laps.find((l) => l.id === id);
}
function lapLabel(lap) {
  return lap?.label || (lap?.number === null ? "구간" : `랩 ${lap.number}`);
}
function displayTime(lap) {
  return formatLapTime(
    lap.alignment?.status === "aligned"
      ? lap.duration
      : (lap.recordedDuration ?? lap.duration),
  );
}
function uncertainty(lap) {
  return [
    lap.partialStart ? "시작 미확인" : "",
    lap.partialEnd ? "끝 미확인" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function sectionResult(session, lapId) {
  if (session.resident === false)
    return {
      sections: [],
      points: [],
      note: session.loadError || "원본 데이터 대기 중",
    };
  const key = sessionCourse(session) + ":" + String(lapId);
  if (session.sections.has(key)) return session.sections.get(key);
  const lap = getLap(session, lapId);
  const result =
    !lap || lapId === null || lap.partialStart
      ? {
          sections: [],
          points: [],
          note: "완료된 랩을 선택하면 GPS 섹션을 분석합니다. 미확인 주행 구간의 여러 바퀴를 섞지 않습니다.",
        }
      : analyzeSections(
          session.data.channels,
          lap,
          courseSectionProfile(sessionCourse(session)),
        );
  session.sections.set(key, result);
  return result;
}
function sourceScope(session, lapId) {
  const lap = getLap(session, lapId);
  if (!lap)
    return { error: "랩 정보가 변경되었습니다. 데이터를 다시 추가하세요." };
  if (state.section < 0) return { ...lap, origin: lap.start };
  const wanted = selectedSectionIds();
  const sections = wanted.map((id) =>
    sectionResult(session, lapId).sections.find((s) => s.id === id),
  );
  if (sections.some((s) => !s || !s.matched))
    return { error: "이 코스에 없는 섹션 또는 실제 경계선 교차 미검출" };
  const start = sections[0].start,
    end = sections.at(-1).end;
  return {
    start,
    end,
    origin: start,
    duration: end - start,
    name: sectionRangeLabel(),
  };
}
function resolveTrace(trace) {
  const session = state.sessions.find((s) => s.id === trace.session),
    channel =
      trace.derived === "delta"
        ? deltaChannel(session, trace.lap)
        : session?.data.channels[trace.channel],
    lap = session ? getLap(session, trace.lap) : null;
  if (!session || !channel)
    return {
      ...trace,
      error: session
        ? "이 파일에 같은 이름·단위의 채널이 없습니다."
        : "파일이 닫혔습니다.",
      label: `F${sessionDisplayNumber(trace.session)} · ${lapLabel(lap)} · ${trace.channelName || "채널"}`,
    };
  const scope = sourceScope(session, trace.lap);
  const xChannel =
    trace.xSpec?.derived === "courseDistance"
      ? courseAxisChannel(session, trace.lap, channel)
      : trace.xSpec?.derived === "distance"
        ? distanceChannel(session, trace.lap, channel)
        : trace.xSpec
          ? session.data.channels.find(
              (c) =>
                c.name === trace.xSpec.name &&
                c.unit === trace.xSpec.unit &&
                !c.error,
            )
          : null;
  return {
    ...scope,
    ...trace,
    channel,
    xChannel,
    error:
      scope.error ||
      (trace.xSpec?.derived === "courseDistance" &&
      new Set(selectedEntries().map((e) => sessionCourse(e.session))).size > 1
        ? "코스 기준 거리: 롱/숏의 거리 원점·길이가 달라 같은 코스의 랩만 선택하세요."
        : undefined) ||
      (trace.xSpec && !xChannel?.hz
        ? "X축 채널이 없거나 시간 정보가 없습니다."
        : undefined),
    label: `F${sessionDisplayNumber(session.id)} · ${session.name} · ${lapLabel(lap)} · ${channel.name}`,
    detail: `${trace.xSpec ? "X: " + trace.xSpec.name + " · " + (xChannel?.hz || "—") + " Hz / Y: " : ""}${channel.unit || "단위 없음"} · ${channel.hz} Hz · ${state.section < 0 ? "전체 랩/구간" : sectionRangeLabel()}`,
  };
}
// File IDs stay stable; only the session display order changes.
const collapsedSessionDates = new Set();
function sessionDisplayNumber(id) {
  const index = state.sessions.findIndex((session) => session.id === id);
  return index < 0 ? "?" : index + 1;
}
function sessionClockMinutes(tail) {
  const text = tail.replace(/^[\s_-]+/, "");
  const suffix = text.match(
    /^(\d{1,2})(?:[:._-](\d{2}))?\s*(am|pm)(?=$|[^a-z])/i,
  );
  const prefix = text.match(
    /^(am|pm|오전|오후)\s*(\d{1,2})(?:[:._-](\d{2})|시\s*(\d{1,2})분?)?/i,
  );
  if (suffix || prefix) {
    const hour = Number(suffix ? suffix[1] : prefix[2]);
    const minute = Number(
      suffix ? suffix[2] || 0 : prefix[3] || prefix[4] || 0,
    );
    const period = (suffix ? suffix[3] : prefix[1]).toLowerCase();
    if (hour < 1 || hour > 12 || minute > 59) return null;
    return (
      ((hour % 12) + (period === "pm" || period === "오후" ? 12 : 0)) * 60 +
      minute
    );
  }
  const clock = text.match(
    /^(\d{1,2})(?::(\d{2})|시(?:\s*(\d{1,2})분)?)(?=$|[^\d])/,
  );
  if (clock) {
    const hour = Number(clock[1]),
      minute = Number(clock[2] || clock[3] || 0);
    if (hour < 24 && minute < 60) return hour * 60 + minute;
  }
  return null;
}
function compareSessionFiles(a, b) {
  // The date prefix is independent of the suffix (run number, time or notes).
  const x = a.name.match(/^(\d{8})(.*)$/),
    y = b.name.match(/^(\d{8})(.*)$/);
  if (x && y) {
    const date = x[1].localeCompare(y[1]);
    if (date) return date;
    const tailA = x[2].replace(/\.ld$/i, ""),
      tailB = y[2].replace(/\.ld$/i, "");
    const timeA = sessionClockMinutes(tailA),
      timeB = sessionClockMinutes(tailB);
    if (timeA !== null && timeB !== null && timeA !== timeB)
      return timeA - timeB;
    // Keep recognized times together when legacy run-number files are mixed in.
    if ((timeA === null) !== (timeB === null)) return timeA === null ? 1 : -1;
    const nA = tailA.match(/^-(\d+)(.*)$/),
      nB = tailB.match(/^-(\d+)(.*)$/);
    if (nA && nB) {
      const number = nA[1].localeCompare(nB[1], "en", { numeric: true });
      if (number) return number;
      return nA[2].localeCompare(nB[2], "ko", { numeric: true });
    }
    return tailA.localeCompare(tailB, "ko", { numeric: true });
  }
  if (x || y) return x ? -1 : 1;
  return a.name.localeCompare(b.name, "ko", { numeric: true });
}
function refreshSessions() {
  runConditions?.refresh();
  rtkPanel?.refresh();
  $("sessionSelect").replaceChildren();
  if (state.focus === null && state.sessions.length) {
    const placeholder = el("option", "파일 선택 · 선택하면 데이터 로드");
    placeholder.value = "";
    $("sessionSelect").append(placeholder);
  }
  for (const s of state.sessions) {
    const o = el("option", `F${sessionDisplayNumber(s.id)} · ${s.name}`);
    o.value = s.id;
    $("sessionSelect").append(o);
  }
  if (state.focus !== null) $("sessionSelect").value = state.focus;
  $("removeSession").disabled = !currentSession();
}
const videoPresenceCache = new Map();
let videoPresenceTimer = 0;
function videoPresence(session) {
  const hash = session.analysisHash;
  if (!hash) return { label: "영상 확인 대기", missing: false };
  if (!VIDEO_CATALOG[hash]) return { label: "자동매칭 대기", missing: true };
  if (!window.ldAnalysisFiles?.video)
    return { label: "영상 등록", missing: false };
  if (!videoPresenceCache.has(hash)) {
    videoPresenceCache.set(hash, { label: "영상 확인 중", missing: false });
    window.ldAnalysisFiles
      .video(hash)
      .then((record) => {
        videoPresenceCache.set(
          hash,
          record?.clips?.length
            ? {
                label: record.missing ? "일부 영상 경로 확인" : "영상 연결",
                missing: !!record.missing,
              }
            : { label: "영상 경로 확인", missing: true },
        );
      })
      .catch(() =>
        videoPresenceCache.set(hash, {
          label: "영상 확인 실패",
          missing: false,
        }),
      )
      .finally(() => {
        clearTimeout(videoPresenceTimer);
        videoPresenceTimer = setTimeout(() => renderFocus(), 50);
      });
  }
  return videoPresenceCache.get(hash);
}
function renderFocus() {
  updateComparisonOrder();
  const s = currentSession();
  $("laps").replaceChildren();
  $("channelSelect").replaceChildren();
  $("lapSource").textContent = s?.source || "파일을 선택하세요.";
  $("lapNote").textContent = s?.note || "";
  $("startAlignmentMode").value = s?.alignmentMode || "auto";
  $("startAlignmentMode").disabled = !s;
  $("startAlignmentInfo").textContent =
    s?.startAlignment?.note || "JSON 출발선 + Ground Speed로 시작 시각 정렬";
  $("autoLaps").disabled = !s;
  $("applyManual").disabled = !s;
  $("csv").disabled = !s;
  $("sessionMeta").textContent = s
    ? `${s.data.channels.length}개 채널 · ${formatLapTime(s.duration)} · ${s.data.meta.driver || ""} · ${s.data.meta.venue || ""}`
    : "";
  const dateGroups = new Map();
  for (const session of state.sessions) {
    const dateKey = session.name.match(/^(\d{8})/)?.[1] || "unknown";
    if (!dateGroups.has(dateKey)) {
      const dateGroup = el("details", undefined, "lap-date-group");
      dateGroup.dataset.date = dateKey;
      dateGroup.open = !collapsedSessionDates.has(dateKey);
      const title =
        dateKey === "unknown"
          ? "날짜 미확인"
          : dateKey.slice(0, 4) +
            "." +
            dateKey.slice(4, 6) +
            "." +
            dateKey.slice(6, 8);
      const count = state.sessions.filter(
        (item) => (item.name.match(/^(\d{8})/)?.[1] || "unknown") === dateKey,
      ).length;
      const missingVideos = state.sessions.filter(
        (item) =>
          (item.name.match(/^(\d{8})/)?.[1] || "unknown") === dateKey &&
          videoPresence(item).missing,
      ).length;
      dateGroup.append(
        el(
          "summary",
          title +
            " · " +
            count +
            "개 파일" +
            (missingVideos ? " · 영상 연결 확인 " + missingVideos + "개" : ""),
        ),
      );
      dateGroup.ontoggle = () => {
        if (!dateGroup.isConnected) return;
        if (dateGroup.open) collapsedSessionDates.delete(dateKey);
        else collapsedSessionDates.add(dateKey);
      };
      $("laps").append(dateGroup);
      dateGroups.set(dateKey, dateGroup);
    }
    const group = el("details", undefined, "lap-group");
    group.open = !session.collapsed;
    group.dataset.sessionId = session.id;
    const heading = el(
      "summary",
      `F${sessionDisplayNumber(session.id)} · ${session.name} · ${sessionCourse(session) === "short" ? "숏" : "롱"}`,
    );
    const name = el("span", heading.textContent, "lap-file-name");
    name.title = session.name;
    const setup = el("button", "조건 / 셋업", "file-conditions-button");
    setup.type = "button";
    setup.title = "이 LD 파일 전체의 주행 조건 / 차량 셋업";
    setup.setAttribute("aria-label", session.name + " 주행 조건 / 차량 셋업");
    setup.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      runConditions?.open(session);
    };
    const memory = el(
      "small",
      session.loadError
        ? "연결 필요"
        : session.resident === false
          ? "대기"
          : "열림",
      "session-memory-state",
    );
    memory.title =
      session.sourcePath || "필요할 때 원본 데이터를 다시 읽습니다.";
    const videoBadge = el(
      "small",
      videoPresence(session).label,
      "session-video-state",
    );
    videoBadge.title =
      "자동 연결 기준. 미연결은 촬영 여부를 뜻하지 않으며, 영상 경로 확인은 등록 경로에서 찾지 못한 경우입니다.";
    heading.replaceChildren(name, memory, videoBadge, setup);
    if (session.loadError) {
      const reconnect = el("button", "다시 연결", "file-conditions-button");
      reconnect.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        reconnectSession(session);
      };
      heading.append(reconnect);
    }
    group.append(heading);
    group.ontoggle = () => {
      if (group.isConnected) session.collapsed = !group.open;
    };
    dateGroups.get(dateKey).append(group);
    const add = (lap, id) => {
      const row = el("label", undefined, "lap-choice");
      const check = el("input");
      check.type = "checkbox";
      check.checked = session.selected.has(id);
      check.dataset.lapCheck = id === null ? "all" : id;
      check.dataset.session = session.id;
      check.style.accentColor = lapColor(session, id);
      check.setAttribute(
        "aria-label",
        `F${sessionDisplayNumber(session.id)} ${lapLabel(lap)} 비교`,
      );
      check.onchange = async () => {
        if (check.checked) {
          check.disabled = true;
          if (!(await ensureSessionLoaded(session))) {
            check.checked = false;
            check.disabled = false;
            renderFocus();
            return;
          }
          session.selected.add(id);
        } else session.selected.delete(id);
        if (check.checked) {
          if (state.focus !== session.id) setFocus(session);
          state.lap = id;
          recordLapUse(session);
          refreshSessions();
        }
        syncComparison();
        renderFocus();
        persistFileAnalyses();
      };
      const b = el(
        "span",
        undefined,
        "lap-item" +
          (session.id === state.focus && id === state.lap ? " active" : ""),
      );
      b.dataset.lap = id === null ? "all" : id;
      b.style.borderLeft = `3px solid ${lapColor(session, id)}`;
      b.append(
        el(
          "strong",
          lapLabel(lap) +
            (lap.alignment?.status === "aligned"
              ? " · 정렬"
              : lap.alignment && !lap.partialStart
                ? " · 미정렬"
                : ""),
        ),
        el("small", displayTime(lap)),
      );
      b.title = `${lapLabel(lap)} · ${displayTime(lap)}${uncertainty(lap) ? " · " + uncertainty(lap) : ""}`;
      if (lap.alignment?.status === "aligned")
        b.title += ` · JSON 출발선 정렬: 시작 ${lap.alignment.startShift.toFixed(4)} s / 끝 ${lap.alignment.endShift.toFixed(4)} s · 원본 기록 ${formatLapTime(lap.recordedDuration ?? lap.alignment.originalEnd - lap.alignment.originalStart)}`;
      else if (lap.alignment) b.title += " · " + lap.alignment.reason;
      row.append(check, b);
      group.append(row);
    };
    add(getLap(session, null), null);
    session.laps.forEach((l) => add(l, l.id));
  }
  $("comparisonCount").textContent =
    `${state.sessions.reduce((n, s) => n + s.selected.size, 0)}개 선택 · 데이터 ${state.sessions.filter((s) => s.resident !== false).length}/${state.sessions.length}개 로드`;
  if (s) renderChannels();
  renderSections();
  renderTable();
}
function renderChannels() {
  const s = currentSession();
  $("channelSelect").replaceChildren();
  if (!s) return;
  const q = $("search").value.toLowerCase();
  for (const c of s.data.channels) {
    if (!`${c.name} ${c.unit}`.toLowerCase().includes(q)) continue;
    const o = el(
      "option",
      `${c.name} [${c.unit || "—"}]${c.error ? " · 읽기 제한" : ""}`,
    );
    o.value = c.id;
    o.disabled = !!c.error;
    $("channelSelect").append(o);
  }
  if (
    [...$("channelSelect").options].some(
      (o) => Number(o.value) === state.channel,
    )
  )
    $("channelSelect").value = state.channel;
  else
    state.channel =
      $("channelSelect").value !== "" ? Number($("channelSelect").value) : null;
  channelInfo();
}
function channelInfo() {
  const c = currentSession()?.data.channels[state.channel];
  $("channelInfo").textContent = c
    ? `${c.hz} Hz · ${c.count.toLocaleString()}개 · ${c.type}`
    : "";
  $("newGraph").disabled = !c || !!c.error;
  $("overlay").disabled = !c || !tabGraphs().some(g => g.id === Number($("targetWindow").value)) || !!c.error;
}
function renderSections() {
  const s = currentSession(),
    result = s ? sectionResult(s, state.lap) : null;
  $("sections").replaceChildren();
  $("sectionContext").textContent = s
    ? `F${sessionDisplayNumber(s.id)} · ${lapLabel(getLap(s, state.lap))} · 파일 코스: ${sessionCourse(s) === "short" ? "숏" : "롱"}`
    : "롱·숏 섹션 선택";
  const ids = activeSectionIds();
  $("sections").style.setProperty("--section-columns", ids.length);
  for (let i = 0; i < ids.length; i++) {
    const section = result?.sections.find((s) => s.id === ids[i]);
    const active =
      state.section >= 0 && i >= state.section && i <= sectionLast();
    const b = el(
      "button",
      sectionIdLabel(ids[i]),
      "section-button" + (active ? " active" : ""),
    );
    b.dataset.section = i;
    b.dataset.sectionId = ids[i];
    b.disabled = !sectionAllowed(ids[i]);
    b.setAttribute("aria-label", `${sectionIdLabel(ids[i])} 섹션`);
    b.setAttribute("aria-pressed", String(active));
    b.title = `${sectionIdLabel(ids[i])} · ${section?.matched ? formatLapTime(section.duration) : "교차 미검출/코스 불일치"} · Shift+클릭으로 범위 선택`;
    b.onclick = (event) => {
      const anchor =
        event.shiftKey && state.sectionAnchor >= 0 ? state.sectionAnchor : i;
      setSectionRange(anchor, i, anchor);
    };
    $("sections").append(b);
  }
  for (const id of ["sectionFrom", "sectionTo"]) {
    $(id).replaceChildren();
    for (let i = 0; i < ids.length; i++) {
      const o = el("option", sectionIdLabel(ids[i]));
      o.value = i;
      o.disabled = !sectionAllowed(ids[i]);
      $(id).append(o);
    }
  }
  $("sectionFrom").value = state.section < 0 ? 0 : state.section;
  $("sectionTo").value = state.section < 0 ? ids.length - 1 : sectionLast();
  $("gpsCourse").value = state.gpsCourse;
  $("wholeLap").classList.toggle("active", state.section < 0);
  $("sectionNote").textContent = result?.note || "GPS가 있는 랩을 선택하세요.";
  $("scopeInfo").textContent =
    state.section < 0
      ? "선택 코스: " +
        (state.gpsCourse === "short" ? "숏" : "롱") +
        " · 롱/숏 혼합 시 공통 1~5, 14~16번만 선택 가능 · 경계값은 원본 앞뒤 샘플로 보간"
      : `${sectionRangeLabel()} · 모든 그래프를 각 랩의 해당 섹션 시작에 맞춥니다. GPS가 맞지 않는 선은 표시하지 않습니다.`;
  $("sectionSummary").textContent =
    "선택: " + (state.section < 0 ? "전체 랩" : sectionRangeLabel());
  renderSectionTimes();
  updateMap();
}
async function setFocus(session) {
  if (session.resident === false && !(await ensureSessionLoaded(session))) {
    renderFocus();
    return;
  }
  if (!state.sessions.includes(session)) return;
  if (!analysisApplying) persistFileAnalyses();
  detectEpoch++;
  ldxEpoch++;
  state.focus = session.id;
  restoreFileView(session);
  state.lap = session.selected.values().next().value ?? null;
  state.channel =
    session.data.channels.find((c) => c.name === "Ground Speed" && !c.error)
      ?.id ??
    session.data.channels.find((c) => !c.error)?.id ??
    null;
  state.page = 0;
  groups = [];
  $("ldxOptions").hidden = true;
  $("lapMessage").textContent = "";
  $("boundaries").value = "";
  $("search").value = "";
  refreshSessions();
  renderFocus();
  initializeSessionGraphs(session);
}
function initializeSessionGraphs(s) {
  const data = s.data;
  if (!state.graphs.length || state.graphs.some((g) => g.placeholder)) {
    const defaults = [];
    for (const re of [
      /^Ground Speed$/i,
      /Throttle Pos/i,
      /Brake Pres Front/i,
    ]) {
      const c = data.channels.find((c) => re.test(c.name) && !c.error);
      if (c) defaults.push(c);
    }
    if (!defaults.length)
      defaults.push(...data.channels.filter((c) => !c.error).slice(0, 2));
    const placeholders = state.graphs.filter((g) => g.placeholder);
    for (const [i, c] of defaults.entries()) {
      state.channel = c.id;
      if (placeholders[i]) {
        const g = placeholders[i];
        g.placeholder = false;
        g.title = c.name;
        g.variables = [{ name: c.name, unit: c.unit }];
        g.elements.panel.querySelector(".window-name").value = g.title;
      } else addGraph();
    }
    updateTargets();
    state.channel = defaults[0]?.id ?? null;
    renderChannels();
    renderTable();
  }
}
async function addData(
  data,
  name,
  bytes = 0,
  buffer = null,
  originalFile = null,
) {
  data.channels.forEach((c, i) => (c.id = i));
  const detected = await detectLaps(data.channels);
  const s = {
    id: nextSession++,
    name,
    bytes,
    buffer,
    data,
    duration: sessionDuration(data.channels),
    laps: detected?.laps || [],
    source: detected?.source || "자동 구분 불가",
    note: detected?.note || "",
    sections: new Map(),
    selected: new Set(),
  };
  applyStartAlignment(s, "auto", s.laps);
  if (!state.sessions.length) state.gpsCourse = sessionCourse(s);
  await prepareFileAnalysis(s, originalFile);
  s.sourceFile = s.sourcePath ? null : originalFile;
  s.resident = true;
  s.lastUse = lapUseSerial;
  state.sessions.push(s);
  state.sessions.sort(compareSessionFiles);
  setFocus(s);
  sweepSessionMemory();
  scheduleLibrarySave();
  initializeSessionGraphs(s);
  syncComparison();
  status(
    `F${sessionDisplayNumber(s.id)} · ${name} · ${data.channels.length}개 채널 · 완료 구간 ${s.laps.filter((l) => !l.partialStart && !l.partialEnd).length}개 · 로컬 처리`,
  );
  return s;
}
async function loadFiles(files) {
  await libraryRestoreTask;
  if (loading) return;
  loading = true;
  $("file").disabled = true;
  try {
    for (const f of files) {
      if (!/\.ld$/i.test(f.name)) {
        status(".ld 파일을 선택하세요.", true);
        continue;
      }
      if (f.size > SETTINGS.maxFileSizeMB * 1024 ** 2) {
        status("한 파일은 512 MB까지 열 수 있습니다.", true);
        continue;
      }
      status(`${f.name} 읽는 중…`);
      try {
        const buffer = await f.arrayBuffer();
        const hash = await ldFingerprint(buffer);
        for (const session of state.sessions)
          if (!session.analysisHash && session.buffer)
            session.analysisHash = await ldFingerprint(session.buffer);
        const existing = state.sessions.find(
          (session) => session.analysisHash === hash,
        );
        if (existing) {
          existing.collapsed = false;
          collapsedSessionDates.delete(
            existing.name.match(/^(\d{8})/)?.[1] || "unknown",
          );
          if (existing.resident === false)
            await ensureSessionLoaded(existing, buffer);
          await setFocus(existing);
          renderFocus();
          document
            .querySelector('.lap-group[data-session-id="' + existing.id + '"]')
            ?.scrollIntoView({ block: "nearest" });
          scheduleLibrarySave();
          status(
            f.name +
              " · 이미 등록된 동일 내용의 파일입니다. 기존 F" +
              sessionDisplayNumber(existing.id) +
              " · " +
              existing.name +
              " 표시 (중복 추가 안 함)",
          );
          continue;
        }
        await addData(parseLD(buffer), f.name, f.size, buffer, f);
      } catch (e) {
        status(`${f.name}: ${e.message}`, true);
      }
    }
  } finally {
    loading = false;
    $("file").disabled = false;
  }
}
const board = attachWorkspace(
  $("workspace"),
  (id) => {
    if (id === "map" || id === "video") return;
    state.active = Number(id);
    if ($("targetWindow").querySelector(`option[value="${id}"]`))
      $("targetWindow").value = id;
    channelInfo();
  },
  (id) => scheduleDraw(Number(id)),
  insertGraph,
);
function tabGraphs() {
  return state.graphs.filter((g) => (g.tabId || 1) === state.graphTab);
}
function selectGraphTab(id) {
  for (const g of state.graphs)
    if (g.elements.panel.classList.contains("is-maximized")) maximizeGraph(g);
  if ($("mapWindow").classList.contains("is-maximized")) togglePinnedMap();
  state.graphTab = id;
  state.graphPage = 0;
  state.active = tabGraphs()[0]?.id ?? null;
  renderGraphTabs();
  updateTargets();
  fitGraphs();
}
function closeGraphTab(id) {
  const index = state.graphTabs.findIndex((t) => t.id === id);
  if (index < 0) return;
  for (const g of state.graphs.filter((g) => (g.tabId || 1) === id)) {
    g.elements.panel.remove();
    window.ldPlotWindows?.frame({ id: g.id, closed: true });
  }
  state.graphs = state.graphs.filter((g) => (g.tabId || 1) !== id);
  state.graphTabs.splice(index, 1);
  if (!state.graphTabs.length) state.graphTabs = [{ id: 1, name: "그래프 1" }];
  selectGraphTab(
    state.graphTab === id
      ? state.graphTabs[Math.min(index, state.graphTabs.length - 1)].id
      : state.graphTab,
  );
  refreshPlayback();
}
function moveGraphTab(id, target, after = false) {
  if (id === target) return;
  const source = state.graphTabs.find((t) => t.id === id);
  if (!source || !state.graphTabs.some((t) => t.id === target)) return;
  state.graphTabs = state.graphTabs.filter((t) => t.id !== id);
  state.graphTabs.splice(
    state.graphTabs.findIndex((t) => t.id === target) + (after ? 1 : 0),
    0,
    source,
  );
  renderGraphTabs();
}
function renderGraphTabs() {
  const root = $("graphTabs");
  root.replaceChildren();
  for (const tab of state.graphTabs) {
    const item = el("div", undefined, "graph-tab-item");
    item.dataset.tabId = tab.id;
    item.draggable = true;
    item.ondragstart = (e) => {
      e.dataTransfer.setData("application/x-ld-tab", String(tab.id));
      e.dataTransfer.effectAllowed = "move";
    };
    item.ondragover = (e) => {
      if ([...e.dataTransfer.types].includes("application/x-ld-tab")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    };
    item.ondrop = (e) => {
      const id = Number(e.dataTransfer.getData("application/x-ld-tab"));
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      const r = item.getBoundingClientRect();
      moveGraphTab(id, tab.id, e.clientX > r.left + r.width / 2);
    };
    const b = el("button", tab.name);
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(tab.id === state.graphTab));
    b.onclick = () => selectGraphTab(tab.id);
    b.title = "클릭: 탭 선택 · 더블클릭: 이름 변경";
    b.ondblclick = () => {
      const name = prompt("탭 이름", tab.name);
      if (name?.trim()) {
        tab.name = name.trim();
        renderGraphTabs();
      }
    };
    const close = el("button", "×", "close-graph-tab");
    close.draggable = false;
    close.setAttribute("aria-label", `${tab.name} 탭 닫기`);
    close.title = "탭 닫기";
    close.onclick = (e) => {
      e.stopPropagation();
      closeGraphTab(tab.id);
    };
    item.append(b, close);
    root.append(item);
  }
  const add = el("button", "+ 새 탭");
  add.id = "newGraphTab";
  add.onclick = () => {
    const id = Math.max(0, ...state.graphTabs.map((t) => t.id)) + 1;
    state.graphTabs.push({ id, name: `그래프 ${id}` });
    selectGraphTab(id);
  };
  root.append(add);
}
function graphById(id) {
  return state.graphs.find((g) => g.id === id);
}
function updateTargets() {
  $("targetWindow").replaceChildren();
  for (const g of tabGraphs()) {
    const o = el("option", `창 ${g.id} · ${g.variables.map(v => v.name).join(" + ") || g.title}`);
    o.value = g.id;
    $("targetWindow").append(o);
  }
  if (!tabGraphs().some((g) => g.id === state.active))
    state.active = tabGraphs()[0]?.id ?? null;
  if (state.active !== null) $("targetWindow").value = state.active;
  channelInfo();
}
function updateComparisonOrder() {
  const selected = state.sessions.flatMap((s) =>
    [...s.selected].map((lap) => `${s.id}:${lap}`),
  );
  const active = new Set(selected);
  state.comparisonOrder = state.comparisonOrder.filter((key) =>
    active.has(key),
  );
  for (const key of selected)
    if (!state.comparisonOrder.includes(key)) state.comparisonOrder.push(key);
}
function lapColor(session, lap) {
  const index = state.comparisonOrder.indexOf(`${session.id}:${lap}`);
  return index < 0
    ? "#66758a"
    : SETTINGS.chartColors[index % SETTINGS.chartColors.length];
}
function graphChannelColor(base, name) {
  // Channel identity, not insertion order, determines the shade within a lap colour.
  let hash=0;for(const ch of name) hash=(hash*31+ch.charCodeAt(0))>>>0;
  const amount=[0,.18,.32,-.16,-.28,.42][hash%6];
  const rgb=[1,3,5].map(i=>parseInt(base.slice(i,i+2),16));
  return '#'+rgb.map(v=>Math.round(amount>=0?v+(255-v)*amount:v*(1+amount)).toString(16).padStart(2,'0')).join('');
}
function syncComparison() {
  updateComparisonOrder();
  videoStudio?.stop();
  videoStudio?.refresh();
  resetPlayback();
  if (selectedSectionIds().some((id) => !sectionAllowed(id))) {
    state.section = -1;
    state.sectionEnd = -1;
    state.sectionAnchor = -1;
    status(
      "코스가 다른 랩이 추가되어 전체 랩으로 전환했습니다. 공통 섹션을 선택하세요.",
    );
  }
  refreshReference();
  renderSectionTimes();
  for (const graph of state.graphs) {
    const old = new Map(graph.traces.map((t) => [t.key, t]));
    graph.traces = [];
    for (const session of state.sessions)
      for (const lap of session.selected) {
        for (const spec of graph.variables) {
          const channel = session.data.channels.find(
            (c) => c.name === spec.name && c.unit === spec.unit && !c.error,
          );
          const key = `${session.id}:${lap}:${spec.name}:${spec.unit}`;
          graph.traces.push({
            id: old.get(key)?.id ?? nextTrace++,
            key,
            session: session.id,
            lap,
            channel: channel?.id ?? -1,
            channelName: spec.name,
            derived: spec.derived,
            xSpec: graph.xSpec,
            color: graphChannelColor(lapColor(session,lap),spec.name),
            hidden: old.get(key)?.hidden ?? false,
            dash: [],
          });
        }
      }
    graph.traces.sort(
      (a, b) =>
        state.comparisonOrder.indexOf(`${a.session}:${a.lap}`) -
        state.comparisonOrder.indexOf(`${b.session}:${b.lap}`),
    );
    graph.xyView = null;
    graph.from = 0;
    graph.to = null;
    if (graph.elements) renderGraph(graph);
  }
}
function addVariable(graph) {
  const channel = currentSession()?.data.channels[state.channel];
  if (!channel || channel.error) return false;
  if (
    graph.variables.some(
      (v) => v.name === channel.name && v.unit === channel.unit,
    )
  ) {
    status("이 변수는 이미 표시 중입니다. 비교할 랩만 체크하세요.");
    return false;
  }
  const units = new Set(graph.variables.map((v) => v.unit));
  units.add(channel.unit);
  if (graph.variables.length >= 8 || units.size > 4) {
    status("창당 변수 8개, 단위 4개까지 추가할 수 있습니다.", true);
    return false;
  }
  graph.placeholder = false;
  graph.variables.push({ name: channel.name, unit: channel.unit });
  return true;
}
function applyAxisLayout(graph) {
  const panel = graph.elements.panel;
  graph.title = graph.xSpec
    ? `${graph.variables[0]?.name || "Y"} / ${graph.xSpec.name}`
    : graph.variables[0]?.name || "그래프";
  panel.querySelector(".window-name").value = graph.title;
  updateTargets();
  if (!state.autoLayout && graph.xSpec && panel.offsetHeight < 620) {
    const oldBottom = panel.offsetTop + panel.offsetHeight,
      delta = 620 - panel.offsetHeight;
    for (const other of state.graphs) {
      const p = other.elements?.panel;
      if (
        p &&
        p !== panel &&
        p.offsetTop >= oldBottom &&
        p.offsetLeft < panel.offsetLeft + panel.offsetWidth &&
        p.offsetLeft + p.offsetWidth > panel.offsetLeft
      )
        p.style.top = p.offsetTop + delta + "px";
    }
    panel.style.height = "620px";
    board.measure();
  }
}
function axisControls(graph) {
  const bar = el("div", undefined, "axis-controls"),
    x = el("select"),
    y = el("select"),
    gg = el("button", "G-G"),
    equal = el("input"),
    style = el("select");
  style.className = "xy-style";
  style.setAttribute("aria-label", "XY 표시 방식");
  for (const [value, text] of [
    ["scatter", "산점도 (Scatter)"],
    ["line", "선 (시간 순서)"],
    ["both", "점 + 선"],
  ]) {
    const o = el("option", text);
    o.value = value;
    style.append(o);
  }
  style.onchange = () => renderGraph(graph);
  x.className = "x-axis";
  y.className = "y-axis";
  x.setAttribute("aria-label", "X축 변수");
  y.setAttribute("aria-label", "Y축 변수");
  equal.type = "checkbox";
  equal.checked = true;
  equal.className = "equal-axis";
  const label = el("label", "동일 축척");
  label.prepend(equal);
  label.title = "X·Y 단위가 같을 때 1:1 비율로 표시";
  bar.append(el("span", "X"), x, el("span", "Y"), y, gg, style, label);
  const apply = (event) => {
    graph.xSpec = x.value ? JSON.parse(x.value) : null;
    if (["distance", "courseDistance"].includes(graph.xSpec?.derived))
      style.value = "line";
    if (y.value && event?.target === y) {
      const next = JSON.parse(y.value);
      graph.variables = [next, ...graph.variables.slice(1).filter(v => v.name !== next.name || v.unit !== next.unit)];
    }
    applyAxisLayout(graph);
    syncComparison();
  };
  x.onchange = apply;
  y.onchange = apply;
  equal.onchange = () => {
    graph.xyView = null;
    scheduleDraw(graph.id);
  };
  gg.onclick = () => {
    const channels = currentSession()?.data.channels || [];
    const lat = channels.find(
        (c) => /^G Force Lat$/i.test(c.name) && c.hz && !c.error,
      ),
      lon = channels.find(
        (c) => /^G Force Long$/i.test(c.name) && c.hz && !c.error,
      );
    if (!lat || !lon) {
      status(
        "G Force Lat / G Force Long 채널을 찾지 못했습니다. X·Y 변수를 직접 선택하세요.",
        true,
      );
      return;
    }
    graph.xSpec = { name: lat.name, unit: lat.unit };
    graph.variables = [{ name: lon.name, unit: lon.unit }];
    equal.checked = true;
    applyAxisLayout(graph);
    syncComparison();
    status(
      "G-G: X=횡가속도, Y=종가속도. 원본 부호와 단위를 유지하며 선택 랩/섹션을 비교합니다.",
    );
  };
  return { bar, x, y, equal, style };
}
function refreshAxes(graph) {
  const { axes } = graph.elements,
    specs = new Map();
  for (const s of state.sessions)
    for (const c of s.data.channels)
      if (c.hz > 0 && !c.error) {
        const spec = { name: c.name, unit: c.unit };
        specs.set(JSON.stringify(spec), spec);
      }
  for (const spec of [
    ...graph.variables,
    ...(graph.xSpec ? [graph.xSpec] : []),
  ])
    specs.set(JSON.stringify(spec), spec);
  axes.x.replaceChildren();
  axes.y.replaceChildren();
  const time = el("option", "시간 [s]");
  time.value = "";
  axes.x.append(time);
  const distance = el("option", "거리 [m] · 속도 적분 추정");
  distance.value = JSON.stringify({
    name: "Distance",
    unit: "m",
    derived: "distance",
  });
  axes.x.append(distance);
  const courseOption = el("option", "코스 기준 거리 [m] · JSON/GPS");
  courseOption.value = JSON.stringify({
    name: "Course Distance",
    unit: "m",
    derived: "courseDistance",
  });
  axes.x.append(courseOption);
  for (const [key, spec] of specs)
    for (const select of [axes.x, axes.y]) {
      const option = el("option", `${spec.name} [${spec.unit || "—"}]`);
      option.value = key;
      select.append(option);
    }
  axes.x.value = graph.xSpec ? JSON.stringify(graph.xSpec) : "";
  axes.y.value = graph.variables[0] ? JSON.stringify(graph.variables[0]) : "";
  axes.equal.disabled = !graph.xSpec;
  axes.style.disabled = !graph.xSpec;
}
function insertGraph(id, destination) {
  if (id === "video") {
    state.videoRow = destination.row;
    state.videoBefore = destination.before || null;
    fitGraphs();
    return;
  }

  if (id === "map") {
    state.mapRow = destination.row;
    state.mapBefore = destination.before ? Number(destination.before) : null;
    fitGraphs();
    return;
  }
  const graph = graphById(Number(id));
  if (!graph) return;
  const original = state.graphs.indexOf(graph);
  state.graphs.splice(original, 1);
  let index = original;
  if (destination.before === "map") {
    index =
      state.mapBefore === null
        ? Math.min((state.graphPage + 1) * 7 - 1, state.graphs.length)
        : state.graphs.findIndex((g) => g.id === state.mapBefore);
  } else if (destination.after === "map") {
    index =
      state.mapBefore === null
        ? Math.min((state.graphPage + 1) * 7 - 1, state.graphs.length)
        : state.graphs.findIndex((g) => g.id === state.mapBefore);
    state.mapBefore = graph.id;
  } else if (destination.before === "video") {
    index = state.videoBefore
      ? state.graphs.findIndex((g) => String(g.id) === state.videoBefore)
      : state.graphs.length;
  } else if (destination.after === "video") {
    index = state.videoBefore
      ? state.graphs.findIndex((g) => String(g.id) === state.videoBefore)
      : state.graphs.length;
    state.videoBefore = String(graph.id);
  } else if (destination.before)
    index = state.graphs.findIndex((g) => String(g.id) === destination.before);
  else if (destination.after)
    index =
      state.graphs.findIndex((g) => String(g.id) === destination.after) + 1;
  if (index < 0) index = original;
  graph.row = destination.row;
  state.graphs.splice(Math.min(index, state.graphs.length), 0, graph);
  fitGraphs();
  updateTargets();
}
function fitGraphs() {
  state.autoLayout = true;
  const limit = 7;
  const currentGraphs = tabGraphs();
  const pages = Math.max(1, Math.ceil(currentGraphs.length / limit));
  state.graphPage = Math.min(state.graphPage, pages - 1);
  const subset = currentGraphs.slice(
    state.graphPage * limit,
    (state.graphPage + 1) * limit,
  );
  const mapItem = {
    id: "map",
    row: currentGraphs.length ? state.mapRow : 0,
    elements: { panel: $("mapWindow") },
  };
  const groups = [
    subset.filter((g) => g.row !== 1),
    subset.filter((g) => g.row === 1),
  ];
  const mapIndex = groups[mapItem.row].findIndex(
    (g) => g.id === state.mapBefore,
  );
  groups[mapItem.row].splice(
    mapIndex < 0 ? groups[mapItem.row].length : mapIndex,
    0,
    mapItem,
  );
  if (
    state.videoDocked &&
    !document.querySelector("main").classList.contains("video-view")
  ) {
    const group = groups[state.videoRow],
      index = group.findIndex(
        (g) => String(g.id) === String(state.videoBefore),
      );
    group.splice(index < 0 ? group.length : index, 0, {
      id: "video",
      elements: { panel: $("videoWindow") },
    });
  }
  const gap = 6,
    height = $("workspace").parentElement.clientHeight;
  const h = currentGraphs.length ? (height - gap * 3) / 2 : height - gap * 2;
  for (const g of state.graphs) g.elements.panel.hidden = !subset.includes(g);
  groups.forEach((group, row) => {
    const w =
      ($("workspace").clientWidth - gap * (group.length + 1)) /
      Math.max(1, group.length);
    group.forEach((g, i) => {
      g.elements.panel.dataset.row = row;
      Object.assign(g.elements.panel.style, {
        left: gap + i * (w + gap) + "px",
        top: gap + row * (h + gap) + "px",
        width: Math.max(1, w) + "px",
        height: Math.max(1, h) + "px",
      });
      if (g.id !== "map" && g.id !== "video") scheduleDraw(g.id);
    });
  });
  requestAnimationFrame(updateMap);
  $("graphPage").textContent = `${state.graphPage + 1}/${pages}`;
  $("graphPrev").disabled = state.graphPage === 0;
  $("graphNext").disabled = state.graphPage === pages - 1;
}
function maximizeGraph(graph) {
  graph.elements.panel.classList.toggle("is-maximized");
  graph.elements.maximize.textContent = graph.elements.panel.classList.contains(
    "is-maximized",
  )
    ? "복원"
    : "크게";
  scheduleDraw(graph.id);
}
function zoomPlot(graph, factor, rx = 0.5, ry = 0.5) {
  const p = graph.plot;
  if (!p || p.empty) return;
  if (p.xy) {
    const x = p.xmin + rx * (p.xmax - p.xmin),
      y = p.ymin + ry * (p.ymax - p.ymin),
      w = Math.max(1e-9, Math.min(1e12, (p.xmax - p.xmin) * factor)),
      h = Math.max(1e-9, Math.min(1e12, (p.ymax - p.ymin) * factor));
    graph.xyView = {
      xmin: x - rx * w,
      xmax: x + (1 - rx) * w,
      ymin: y - ry * h,
      ymax: y + (1 - ry) * h,
    };
  } else {
    const width = Math.min(
        p.maximum,
        Math.max(0.001, (p.end - p.from) * factor),
      ),
      center = p.from + rx * (p.end - p.from);
    graph.from = Math.max(0, Math.min(p.maximum - width, center - rx * width));
    graph.to = graph.from + width;
  }
  drawGraph(graph);
}
function shortFilename(name) {
  const base = name.replace(/\.ld$/i, "");
  if (/^\d{8}-\d{6,}$/.test(base))
    return base.slice(4, 8) + "-" + base.split("-")[1].slice(0, 6);
  return base.length > 16 ? base.slice(0, 9) + "…" + base.slice(-5) : base;
}
function shortTrace(trace) {
  const session = state.sessions.find((s) => s.id === trace.session),
    name = shortFilename(
      session?.name || `F${sessionDisplayNumber(trace.session)}`,
    );
  const duplicate =
    state.sessions.filter((s) => shortFilename(s.name) === name).length > 1;
  return `${name}${duplicate ? " (F" + trace.session + ")" : ""} · ${lapLabel(session ? getLap(session, trace.lap) : null)}`;
}
function tipScope(trace) {
  return `${trace.start}:${trace.end}:${trace.channelName}:${trace.xSpec?.name || "time"}${trace.derived ? ":reference:" + state.reference : ""}`;
}
function renderTips(graph, restore = false) {
  const p = graph.plot,
    layer = graph.elements.inspection,
    canvas = graph.elements.canvas,
    ctx = canvas.getContext("2d");
  layer.replaceChildren();
  graph.elements.clearTips.disabled = !graph.tips?.length;
  if (!p?.image || p.empty) return;
  if (restore) ctx.putImageData(p.image, 0, 0);
  const occupied = [];
  for (const tip of graph.tips || []) {
    const trace = graph.resolved.find(
      (t) => t.key === tip.key && tipScope(t) === tip.scope,
    );
    if (!trace || trace.hidden || trace.error || !!p.xy !== tip.xy) continue;
    const point = tip.point,
      relative = point.time - trace.start;
    if (relative < p.from || relative >= p.end) continue;
    let px, py;
    if (p.xy) {
      px =
        p.left + ((point.x - p.xmin) / (p.xmax - p.xmin)) * (p.right - p.left);
      py =
        p.bottom -
        ((point.y - p.ymin) / (p.ymax - p.ymin)) * (p.bottom - p.top);
    } else {
      const scale = p.scales[trace.channel.unit || "단위 없음"];
      if (!scale || !(scale.max > scale.min)) continue;
      px =
        p.left + ((relative - p.from) / (p.end - p.from)) * (p.right - p.left);
      py =
        p.bottom -
        ((point.y - scale.min) / (scale.max - scale.min)) * (p.bottom - p.top);
    }
    if (px < p.left || px > p.right || py < p.top || py > p.bottom) continue;
    const box = el("div", undefined, "graph-inspection"),
      close = el("button", "×");
    close.setAttribute("aria-label", "데이터 팁 닫기");
    close.onclick = () => {
      graph.tips = graph.tips.filter((t) => t !== tip);
      drawGraph(graph);
    };
    box.append(
      close,
      el("strong", shortTrace(trace)),
      el("div", `X: ${fmt(point.x)} ${p.xy ? trace.xChannel.unit : "s"}`),
      el("div", `Y: ${fmt(point.y)} ${trace.channel.unit}`),
    );
    if (graph.variables.length > 1) box.append(el("small", trace.channel.name));
    box.title = `${trace.label}\n세션 ${point.time.toFixed(3)} s · ${point.interpolated ? "경계 보간값" : trace.derived || trace.xSpec?.derived ? "계산 좌표 / 샘플" : "원본 샘플"} ${point.xi === undefined ? point.yi : point.xi + " / " + point.yi}`;
    box.dataset.x = point.x;
    box.dataset.y = point.y;
    box.dataset.sample = point.yi;
    layer.append(box);
    const area = canvas.parentElement,
      w = box.offsetWidth,
      h = box.offsetHeight;
    let left = Math.max(
        2,
        Math.min(
          area.clientWidth - w - 2,
          px + 12 + w <= area.clientWidth ? px + 12 : px - w - 12,
        ),
      ),
      top = Math.max(2, Math.min(area.clientHeight - h - 2, py - h - 10));
    for (const other of occupied)
      if (
        left < other.left + other.w &&
        left + w > other.left &&
        top < other.top + other.h &&
        top + h > other.top
      ) {
        top = other.top + other.h + 4;
        if (top + h > area.clientHeight) {
          top = Math.max(2, other.top - h - 4);
          left = Math.max(2, left - w - 8);
        }
      }
    occupied.push({ left, top, w, h });
    box.style.left = left + "px";
    box.style.top = top + "px";
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, 2 * Math.PI);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.strokeStyle = "#171717";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
function inspectGraph(graph, event) {
  const p = graph.plot;
  if (!p || p.empty) return;
  const rect = graph.elements.canvas.getBoundingClientRect(),
    px = event.clientX - rect.left,
    py = event.clientY - rect.top;
  if (px < p.left || px > p.right || py < p.top || py > p.bottom) return;
  const found = (p.xy ? nearestXY : nearestTime)(graph.resolved, p, px, py);
  if (!found) return;
  pausePlayback();
  playback.visible = false;
  graph.tips ||= [];
  const { trace, point } = found,
    scope = tipScope(trace);
  if (
    !graph.tips.some(
      (t) =>
        t.key === trace.key &&
        t.scope === scope &&
        t.point.yi === point.yi &&
        t.point.xi === point.xi,
    )
  )
    graph.tips.push({ key: trace.key, scope, point, xy: !!p.xy });
  playback.time = Math.max(0, point.time - trace.start);
  playback.visible = true;
  paintAllPlayback();
  renderTips(graph, true);
}
function enableLegendDrag(legends, area) {
  legends.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".legend-grip") || event.target.closest("button"))
      return;
    event.preventDefault();
    const grip = event.target.closest(".legend-grip"),
      x = event.clientX,
      y = event.clientY,
      left = legends.offsetLeft,
      top = legends.offsetTop;
    grip.setPointerCapture(event.pointerId);
    const move = (e) => {
      legends.style.right = "auto";
      legends.style.left =
        Math.max(
          0,
          Math.min(
            area.clientWidth - legends.offsetWidth,
            left + e.clientX - x,
          ),
        ) + "px";
      legends.style.top =
        Math.max(
          0,
          Math.min(
            area.clientHeight - legends.offsetHeight,
            top + e.clientY - y,
          ),
        ) + "px";
    };
    const end = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", end);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
  });
}
function addGraph(initialSpec = null) {
  if (state.graphs.length >= SETTINGS.maxGraphs) {
    status("그래프 창은 전체 탭 합계 최대 120개입니다.", true);
    return;
  }
  const channel =
    currentSession()?.data.channels[state.channel] ||
    (initialSpec?.name ? initialSpec : null);
  if (!channel) return;
  const graph = {
    id: nextGraph++,
    tabId: state.graphTab,
    row: tabGraphs().length % 2,
    title: channel.name,
    grid: true,
    placeholder: !currentSession(),
    traces: [],
    variables: [],
    from: 0,
    to: null,
  };
  if (!graph.placeholder && !addVariable(graph)) return;
  state.graphs.push(graph);
  syncComparison();
  $("workspaceEmpty")?.remove();
  const panel = el("section", undefined, "graph-window");
  panel.dataset.id = graph.id;
  const header = el("div", undefined, "drag-handle"),
    grip = el("span", "⠿", "grip"),
    name = el("input", undefined, "window-name"),
    close = el("button", "×", "close-window"),
    maximize = el("button", "크게", "maximize-graph");
  name.value = graph.title;
  name.setAttribute("aria-label", `창 ${graph.id} 제목`);
  name.onchange = () => {
    graph.title = name.value.trim() || channel.name;
    updateTargets();
  };
  close.setAttribute("aria-label", `창 ${graph.id} 닫기`);
  close.onclick = () => removeGraph(graph.id);
  maximize.onclick = () => maximizeGraph(graph);
  const detach = el("button", "분리");
  detach.title = "별도 Windows 창에서 보기";
  detach.disabled = !window.ldPlotWindows;
  detach.onclick = () => window.ldPlotWindows.open(graph.id);
  header.append(grip, name, detach, maximize, close);
  const legends = el("div", undefined, "trace-list"),
    plotBox = el("div", undefined, "overlay-plot"),
    canvas = el("canvas");
  canvas.setAttribute("aria-label", `${graph.title} 겹치기 그래프`);
  plotBox.append(canvas);
  const footer = el("div", undefined, "graph-footer"),
    from = el("input"),
    to = el("input");
  for (const input of [from, to]) {
    input.type = "number";
    input.min = 0;
    input.step = "any";
  }
  from.value = 0;
  from.setAttribute("aria-label", "그래프 시작 초");
  to.setAttribute("aria-label", "그래프 끝 초");
  const zoom = el("button", "확대"),
    reset = el("button", "전체"),
    readout = el("span", "0초 기준", "cursor-readout");
  footer.append(
    el("span", "구간 초"),
    from,
    el("span", "~"),
    to,
    zoom,
    reset,
    readout,
  );
  zoom.onclick = () => {
    const a = Number(from.value),
      b = Number(to.value),
      max =
        graph.resolved
          ?.filter((t) => !t.error)
          .reduce((n, t) => Math.max(n, t.end - t.start), 0) || 0;
    if (
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      a < 0 ||
      b <= a ||
      b > max + 0.0001
    ) {
      readout.textContent = "범위 확인";
      return;
    }
    graph.from = a;
    graph.to = b;
    drawGraph(graph);
  };
  reset.onclick = () => {
    graph.xyView = null;
    graph.from = 0;
    graph.to = null;
    drawGraph(graph);
  };
  const resize = el("div", undefined, "resize-handle");
  resize.title = "드래그해서 크기 조절";
  const plus = el("button", "+", "zoom-in"),
    minus = el("button", "−", "zoom-out");
  plus.setAttribute("aria-label", "그래프 확대");
  minus.setAttribute("aria-label", "그래프 축소");
  plus.onclick = () => zoomPlot(graph, 0.5);
  minus.onclick = () => zoomPlot(graph, 2);
  footer.prepend(plus, minus);
  const inspection = el("div", undefined, "tip-layer");
  const clearTips = el("button", "팁 지우기", "clear-tips");
  clearTips.disabled = true;
  clearTips.onclick = () => {
    graph.tips = [];
    drawGraph(graph);
  };
  footer.append(clearTips);
  const axes = axisControls(graph);
  const axisToggle = el("button", "축 / G-G");
  axisToggle.onclick = () => {
    panel.classList.toggle("axes-open");
    scheduleDraw(graph.id);
  };
  header.insertBefore(axisToggle, maximize);
  const gridToggle = el("button", "Grid on", "grid-toggle");
  gridToggle.title = "MATLAB grid on/off · 격자 표시";
  gridToggle.setAttribute("aria-pressed", "true");
  gridToggle.onclick = () => {
    graph.grid = graph.grid === false;
    renderGraph(graph);
  };
  header.insertBefore(gridToggle, axisToggle);
  panel.append(header, axes.bar, plotBox, footer, resize);
  plotBox.append(legends, inspection);
  enableLegendDrag(legends, plotBox);
  $("workspace").append(panel);
  graph.elements = {
    panel,
    legends,
    canvas,
    from,
    to,
    readout,
    axes,
    maximize,
    inspection,
    clearTips,
  };
  const index = state.graphs.length - 1,
    width = Math.max(460, Math.floor(($("workspace").clientWidth - 30) / 2)),
    preset = savedLayout[index];
  const geometry = preset
    ? {
        x: Math.max(0, Math.min(preset.x, $("workspace").clientWidth - 100)),
        y: Math.max(0, preset.y),
        w: Math.max(100, Math.min(preset.w, $("workspace").clientWidth)),
        h: Math.max(340, preset.h),
      }
    : {
        x: 12 + (index % 2) * (width + 8),
        y: 12 + Math.floor(index / 2) * 440,
        w: width,
        h: 420,
      };
  geometry.w = Math.min(geometry.w, $("workspace").clientWidth - geometry.x);
  board.attach(panel, geometry);
  updateTargets();
  board.select(panel);
  renderGraph(graph);
  state.graphPage = Math.floor((tabGraphs().length - 1) / 7);
  fitGraphs();
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const p = graph.plot;
      if (!p || p.empty) return;
      const rect = canvas.getBoundingClientRect(),
        rx = Math.max(
          0,
          Math.min(
            1,
            (event.clientX - rect.left - p.left) / (p.right - p.left),
          ),
        ),
        ry = Math.max(
          0,
          Math.min(
            1,
            (p.bottom - event.clientY + rect.top) / (p.bottom - p.top),
          ),
        );
      zoomPlot(graph, event.deltaY < 0 ? 0.8 : 1.25, rx, ry);
    },
    { passive: false },
  );
  canvas.onclick = (event) => inspectGraph(graph, event);
  canvas.ondblclick = () => reset.click();
  canvas.title = "휠: 확대/축소 · 클릭: 원본 X/Y 값 · 더블클릭: 전체 범위";
  canvas.onmousemove = (event) => {
    if (graph.tips?.length) return;
    if (playback.visible || !graph.plot || graph.plot.empty) return;
    if (graph.plot.xy) {
      const p = graph.plot,
        rect = canvas.getBoundingClientRect(),
        px = event.clientX - rect.left,
        py = event.clientY - rect.top;
      if (px < p.left || px > p.right || py < p.top || py > p.bottom) return;
      const x =
          p.xmin + ((px - p.left) / (p.right - p.left)) * (p.xmax - p.xmin),
        y = p.ymin + ((p.bottom - py) / (p.bottom - p.top)) * (p.ymax - p.ymin);
      readout.textContent = `X ${x.toFixed(2)} / Y ${y.toFixed(2)} · 인접 원본 샘플`;
      const now=performance.now();
      if(now-(graph.lastMonitorAt||0)>=60) {
        graph.lastMonitorAt=now;
        for(const t of graph.resolved) {
          const output=legends.querySelector(`[data-value="${t.id}"]`);
          if(!output)continue;
          const hit=nearestXY([t],p,px,py)?.point;
          output.textContent=hit?`${fmt(hit.y)} ${t.channel?.unit||''}`:'—';
          output.title=hit?`X ${hit.x.toFixed(2)} ${t.xChannel?.unit||''} · LD ${hit.time.toFixed(3)} s`:'';
        }
      }
      return;
    }
    const ratio = Math.max(
        0,
        Math.min(
          1,
          (event.clientX -
            canvas.getBoundingClientRect().left -
            graph.plot.left) /
            (graph.plot.right - graph.plot.left),
        ),
      ),
      time = graph.plot.from + ratio * (graph.plot.end - graph.plot.from);
    paintCursor(canvas, graph.plot, time);
    readout.textContent = `${time.toFixed(2)} s`;
    for (const t of graph.resolved) {
      const output = graph.elements.legends.querySelector(
        `[data-value="${t.id}"]`,
      );
      if (!output) continue;
      if (t.error || t.hidden || !t.channel?.hz || time >= t.end - t.start) {
        output.textContent = "—";
        continue;
      }
      const index = Math.round((t.start + time) * t.channel.hz),
        sampleTime = index / t.channel.hz;
      if (
        index < 0 ||
        index >= t.channel.count ||
        sampleTime < t.start ||
        sampleTime >= t.end
      ) {
        output.textContent = "—";
        continue;
      }
      output.textContent = `${fmt(t.channel.value(index))} ${t.channel.unit}`;
      output.title = `세션 ${sampleTime.toFixed(3)} s · 원본 샘플 ${index}`;
    }
  };
}
function removeGraph(id) {
  const graph = graphById(id);
  if (!graph) return;
  graph.elements.panel.remove();
  state.graphs = state.graphs.filter((g) => g.id !== id);
  updateTargets();
  if (state.autoLayout) fitGraphs();
  else board.measure();
}
let graphChannelMenu = null;
function closeGraphChannelMenu() {
  graphChannelMenu?.remove();
  graphChannelMenu = null;
}
document.addEventListener("pointerdown", event => {
  if (graphChannelMenu && !graphChannelMenu.contains(event.target)) closeGraphChannelMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && graphChannelMenu) {
    event.preventDefault();event.stopImmediatePropagation();closeGraphChannelMenu();
  }
},true);
function showGraphChannelMenu(event, graph, trace) {
  event.preventDefault();event.stopPropagation();closeGraphChannelMenu();
  const spec=graph.variables.find(v=>v.name===trace.channelName && (!trace.channel || v.unit===trace.channel.unit));
  if(!spec) return;
  const menu=el('div',undefined,'graph-channel-menu');
  menu.setAttribute('role','menu');
  const heading=el('strong',spec.name),remove=el('button','이 그래프에서 채널 제거');
  remove.setAttribute('role','menuitem');
  remove.onclick=()=>{
    closeGraphChannelMenu();
    if(!state.graphs.includes(graph))return;
    graph.variables=graph.variables.filter(v=>!(v.name===spec.name && v.unit===spec.unit));
    const removedKeys=new Set(graph.traces.filter(t=>t.channelName===spec.name && t.key.endsWith(':'+spec.unit)).map(t=>t.key));
    graph.traces=graph.traces.filter(t=>!removedKeys.has(t.key));
    graph.tips=(graph.tips||[]).filter(t=>!removedKeys.has(t.key));
    graph.placeholder=false;graph.xyView=null;
    graph.title=graph.variables.length ? graph.variables[0].name+(graph.xSpec?' / '+graph.xSpec.name:'') : '빈 그래프';
    graph.elements.panel.querySelector('.window-name').value=graph.title;
    renderGraph(graph);updateTargets();refreshPlayback();
    status(`창 ${graph.id}에서 ${spec.name} 제거 · 다른 그래프와 원본 LD는 유지`);
  };
  menu.append(heading,remove,el('small','이 그래프의 모든 랩에서 해당 채널만 제거'));
  document.body.append(menu);graphChannelMenu=menu;
  menu.style.left=Math.max(4,Math.min(event.clientX,innerWidth-menu.offsetWidth-8))+'px';
  menu.style.top=Math.max(4,Math.min(event.clientY,innerHeight-menu.offsetHeight-8))+'px';
  remove.focus();
}
function renderGraph(graph) {
  const gridButton = graph.elements.panel.querySelector(".grid-toggle");
  if (gridButton) {
    gridButton.textContent = graph.grid === false ? "Grid off" : "Grid on";
    gridButton.setAttribute("aria-pressed", String(graph.grid !== false));
  }
  refreshAxes(graph);
  graph.resolved = graph.traces.map(resolveTrace);
  const { legends } = graph.elements;
  legends.replaceChildren();
  legends.hidden = !graph.resolved.length;
  const grip = el("div", undefined, "legend-grip"),
    fold = el("button", graph.legendCollapsed ? "▸" : "▾");
  grip.append(el("span", "범례"), fold);
  fold.setAttribute("aria-label", "범례 접기 펼치기");
  fold.onclick = () => {
    graph.legendCollapsed = !graph.legendCollapsed;
    renderGraph(graph);
  };
  legends.append(grip);
  const body = el("div", undefined, "legend-body");
  body.hidden = !!graph.legendCollapsed;
  legends.append(body);
  const groups = new Map();
  const sessions=[...state.sessions].sort(compareSessionFiles);
  for(const session of sessions) {
    const date=session.name.match(/^(\d{8})/)?.[1] || 'unknown';
    const traces=graph.resolved.filter(t=>t.session===session.id).sort((a,b)=>{
      const lapA=getLap(session,a.lap),lapB=getLap(session,b.lap);
      return (lapA?.start||0)-(lapB?.start||0) || a.channelName.localeCompare(b.channelName,undefined,{numeric:true});
    });
    if(!traces.length) continue;
    if(!groups.has(date)) groups.set(date,[]);
    groups.get(date).push({session,traces});
  }
  for(const [date,files] of groups) {
    const heading=el('div',date==='unknown'?'날짜 미확인':`${date.slice(0,4)}.${date.slice(4,6)}.${date.slice(6,8)}`,'legend-date');
    body.append(heading);
    for(const {session,traces} of files) {
      let previousLap=Symbol();
    for (const t of traces) {
      const row = el("button", undefined, "trace legend-item"),
        swatch = el("span", undefined, "legend-line"),
        label = el("span", t.channelName, "trace-name");
      if(previousLap!==t.lap) {
        previousLap=t.lap;
        body.append(el('div',`F${sessionDisplayNumber(session.id)} · ${shortFilename(session.name)} · ${lapLabel(getLap(session,t.lap))}`,'legend-lap'));
      }
      row.title = `${t.label}\n${t.error || t.detail}\n클릭하면 표시/숨김 · 우클릭하면 채널 제거`;
      row.setAttribute("aria-label", shortTrace(t) + " 표시");
      row.setAttribute("aria-pressed", String(!t.hidden));
      row.classList.toggle("muted", !!t.hidden);
      swatch.style.borderColor = t.color;
      swatch.style.borderTopStyle = "solid";
      if (graph.xSpec && graph.elements.axes.style.value === "scatter")
        swatch.classList.add("legend-dot");
      if (t.error) label.classList.add("error");
      const initial=sampleAt(t,playback.time);
      const value = el("span", initial ? `${fmt(initial.y)} ${t.channel?.unit||''}` : "—", "trace-value");
      value.dataset.value = t.id;
      row.append(swatch, label, value);
      row.oncontextmenu = event => showGraphChannelMenu(event,graph,t);
      row.onclick = () => {
        const original = graph.traces.find((s) => s.id === t.id);
        original.hidden = !original.hidden;
        row.classList.toggle("muted", original.hidden);
        row.setAttribute("aria-pressed", String(!original.hidden));
        scheduleDraw(graph.id);
      };
      body.append(row);
    }
    }
  }
  scheduleDraw(graph.id);
}
function drawGraph(graph) {
  if (!graph?.elements.panel.isConnected || graph.elements.panel.hidden) return;
  graph.resolved = graph.traces.map(resolveTrace);
  graph.plot = (graph.xSpec ? drawXY : drawOverlay)(
    graph.elements.canvas,
    graph.resolved,
    graph.from,
    graph.to,
    graph.elements.axes.equal.checked,
    graph.elements.axes.style.value,
    graph.xyView,
    graph.grid !== false,
  );
  graph.elements.readout.textContent = graph.xSpec
    ? `XY · ${graph.plot.count || 0}점`
    : "0초 기준";
  graph.elements.from.value = graph.from;
  graph.elements.to.value = Number(
    (graph.to ?? graph.plot.maximum ?? 0).toFixed(3),
  );
  const legend = graph.elements.legends,
    area = graph.elements.canvas.parentElement;
  if (legend.style.left)
    legend.style.left =
      Math.max(
        0,
        Math.min(
          parseFloat(legend.style.left),
          area.clientWidth - legend.offsetWidth,
        ),
      ) + "px";
  if (legend.style.top)
    legend.style.top =
      Math.max(
        0,
        Math.min(
          parseFloat(legend.style.top),
          area.clientHeight - legend.offsetHeight,
        ),
      ) + "px";
  refreshPlayback();
  if (playback.visible) paintPlayback(graph, playback.time);
  renderTips(graph);
}
const pending = new Set();
let raf = 0;
function scheduleDraw(id) {
  pending.add(id);
  if (!raf)
    raf = requestAnimationFrame(() => {
      raf = 0;
      for (const value of pending) drawGraph(graphById(value));
      pending.clear();
    });
}
function renderAllGraphs(reset = false) {
  if (reset) resetPlayback();
  for (const g of state.graphs) {
    if (reset) {
      g.xyView = null;
      g.from = 0;
      g.to = null;
    }
    renderGraph(g);
  }
}
function renderTable() {
  const s = currentSession(),
    c = s?.data.channels[state.channel],
    scope = s ? sourceScope(s, state.lap) : null;
  $("rows").replaceChildren();
  const view =
    c && !c.error && !scope.error
      ? !c.hz && state.lap === null && state.section < 0
        ? { ...c, offset: 0 }
        : sliceChannel(c, scope.start, scope.end)
      : null;
  const count = view?.count || 0,
    pages = Math.ceil(count / 100);
  state.page = Math.min(state.page, Math.max(0, pages - 1));
  $("page").textContent = `${pages ? state.page + 1 : 0} / ${pages}`;
  $("prev").disabled = !state.page;
  $("next").disabled = !pages || state.page + 1 >= pages;
  $("csv").disabled = !count;
  $("tableInfo").textContent =
    s && c
      ? `F${sessionDisplayNumber(s.id)} · ${lapLabel(getLap(s, state.lap))} · ${c.name} · ${state.section < 0 ? "전체 랩/구간" : sectionRangeLabel()}${scope.error ? " · " + scope.error : ""}`
      : "—";
  if (!count) {
    const row = el("tr"),
      td = el("td", "현재 선택 구간에 표시할 데이터가 없습니다.");
    td.colSpan = 5;
    row.append(td);
    $("rows").append(row);
    return;
  }
  for (
    let j = state.page * 100;
    j < Math.min(count, (state.page + 1) * 100);
    j++
  ) {
    const i = view.offset + j,
      tr = el("tr");
    for (const value of [
      i,
      c.hz ? fmt(i / c.hz) : "—",
      c.hz ? fmt(i / c.hz - scope.start) : "—",
      fmt(c.value(i)),
      fmt(c.raw(i)),
    ])
      tr.append(el("td", value));
    $("rows").append(tr);
  }
}
function replaceLaps(session, result) {
  applyStartAlignment(session, session.alignmentMode || "auto", result.laps);
  session.source = result.source;
  session.note = result.note || "";
  session.sections.clear();
  session.selected.clear();
  setFocus(session);
  syncComparison();
  status(
    "랩 경계를 변경했습니다. 이 파일의 랩 체크를 해제했습니다. 비교할 랩을 선택하세요.",
  );
}
$("file").onchange = (e) => {
  loadFiles([...e.target.files]);
  e.target.value = "";
};
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => {
  if (e.target.closest("#workspace")) return;
  e.preventDefault();
  loadFiles([...e.dataTransfer.files]);
};
$("demo").onclick = async () => {
  if (!loading) {
    loading = true;
    try {
      await addData(createDemoData(), "DEMO · 합성 주행");
    } finally {
      loading = false;
    }
  }
};
$("sessionSelect").onchange = async () => {
  const s = state.sessions.find(
    (s) => s.id === Number($("sessionSelect").value),
  );
  if (s) {
    await setFocus(s);
    syncComparison();
    persistFileAnalyses();
  }
};
$("removeSession").onclick = () => {
  persistFileAnalyses();
  const id = state.focus;
  detectEpoch++;
  ldxEpoch++;
  const removed = state.sessions.find((s) => s.id === id);
  removed?.data.release?.();
  state.sessions = state.sessions.filter((s) => s.id !== id);
  scheduleLibrarySave();
  if (state.sessions.length) setFocus(state.sessions[0]);
  else {
    state.focus = null;
    state.lap = null;
    state.channel = null;
    state.section = -1;
    state.sectionEnd = -1;
    state.sectionAnchor = -1;
    refreshSessions();
    renderFocus();
  }
  syncComparison();
};
$("search").oninput = () => {
  renderChannels();
  renderTable();
};
$("channelSelect").onchange = () => {
  state.channel = Number($("channelSelect").value);
  state.page = 0;
  channelInfo();
  renderTable();
};
$("newGraph").onclick = addGraph;
$("targetWindow").onchange = () => {
  const g = graphById(Number($("targetWindow").value));
  if (g) board.select(g.elements.panel);
};
$("overlay").onclick = () => {
  const graph = tabGraphs().find(g => g.id === Number($("targetWindow").value));
  if (!graph) {updateTargets();status("현재 탭에서 겹쳐 볼 그래프를 선택하세요.");return;}
  state.active = graph.id;
  if (graph && addVariable(graph)) {
    syncComparison();
    updateTargets();
    status(`창 ${graph.id}에 ${graph.variables.at(-1).name} 추가 · ${graph.variables.length}개 변수 겹쳐 보기`);
  }
};
$("selectAllLaps").onclick = async () => {
  for (const s of state.sessions) {
    if (!(await ensureSessionLoaded(s))) continue;
    s.selected.clear();
    for (const l of s.laps)
      if (!l.partialStart && !l.partialEnd) s.selected.add(l.id);
  }
  const focus = currentSession();
  if (focus) recordLapUse(focus);
  if (focus && !focus.selected.has(state.lap))
    state.lap = focus.selected.values().next().value ?? null;
  syncComparison();
  renderFocus();
  persistFileAnalyses();
};
$("clearLaps").onclick = () => {
  for (const s of state.sessions) s.selected.clear();
  syncComparison();
  renderFocus();
};
$("wholeLap").onclick = () => {
  state.section = -1;
  state.sectionEnd = -1;
  state.sectionAnchor = -1;
  state.page = 0;
  renderSections();
  renderAllGraphs(true);
  renderTable();
};
$("arrange").onclick = fitGraphs;

$("saveLayout").onclick = () => {
  try {
    savedLayout = board.positions();
    localStorage.setItem("ld-workspace-layout-v1", JSON.stringify(savedLayout));
    status(
      "그래프 위치와 크기를 저장했습니다. 파일과 데이터 선택은 저장하지 않습니다.",
    );
  } catch {
    status("이 환경에서는 배치를 저장할 수 없습니다.", true);
  }
};
$("resetLayout").onclick = () => {
  try {
    localStorage.removeItem("ld-workspace-layout-v1");
  } catch {}
  savedLayout = [];
  $("arrange").click();
};
$("autoLaps").onclick = async () => {
  const s = currentSession();
  if (!s) return;
  const token = ++detectEpoch;
  const result = await detectLaps(s.data.channels, () => token !== detectEpoch);
  if (result && token === detectEpoch) replaceLaps(s, result);
};
$("applyManual").onclick = () => {
  const s = currentSession();
  if (!s) return;
  try {
    replaceLaps(s, {
      laps: parseManualBoundaries($("boundaries").value, s.duration),
      source: "수동 경계",
    });
  } catch (e) {
    $("lapMessage").textContent = e.message;
  }
};
$("ldx").onchange = async (e) => {
  const file = e.target.files[0],
    session = currentSession(),
    token = ++ldxEpoch;
  e.target.value = "";
  $("ldxOptions").hidden = true;
  if (!file || !session) return;
  try {
    if (file.size > 10 * 1024 ** 2)
      throw Error("LDX는 10 MB 이하만 지원합니다.");
    const text = await file.text();
    if (token !== ldxEpoch || session !== currentSession()) return;
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror")) throw Error("잘못된 LDX XML입니다.");
    const summary = [...doc.querySelectorAll("String")]
      .map((n) => `${n.getAttribute("Id")}: ${n.getAttribute("Value")}`)
      .join(" · ");
    if (!doc.querySelector("MarkerGroup")) {
      $("lapMessage").textContent =
        `LDX에는 경계 시각이 없습니다. 요약 정보만으로 랩을 나누지 않습니다. ${summary}`;
      return;
    }
    groups = readLDXGroups(text, session.duration);
    $("markerGroup").replaceChildren();
    groups.forEach((g, i) => {
      const o = el("option", `${g.name} · ${g.times.length}개`);
      o.value = i;
      $("markerGroup").append(o);
    });
    $("ldxOptions").hidden = false;
    $("lapMessage").textContent =
      `현재 LD와 짝인 파일인지 확인하세요. ${summary}`;
  } catch (error) {
    if (token === ldxEpoch) $("lapMessage").textContent = error.message;
  }
};
$("applyMarkers").onclick = () => {
  const s = currentSession(),
    g = groups[Number($("markerGroup").value)];
  if (!s || !g?.valid) {
    $("lapMessage").textContent = "유효한 그룹을 선택하세요.";
    return;
  }
  replaceLaps(s, {
    laps: makeLaps(g.times, s.duration, "LDX 마커"),
    source: "LDX · " + g.name,
  });
};
$("prev").onclick = () => {
  if (state.page) {
    state.page--;
    renderTable();
  }
};
$("next").onclick = () => {
  state.page++;
  renderTable();
};
$("csv").onclick = async () => {
  const s = currentSession(),
    c = s?.data.channels[state.channel];
  if (!s || !c) return;
  const scope = sourceScope(s, state.lap);
  if (scope.error) return;
  const view =
      !c.hz && state.lap === null
        ? { ...c, offset: 0 }
        : sliceChannel(c, scope.start, scope.end),
    filename = s.name,
    label = `${lapLabel(getLap(s, state.lap))}_${state.section < 0 ? "all" : sectionRangeLabel()}_${c.name}`;
  $("csv").disabled = true;
  try {
    downloadCSV(await buildRangeCSV(view, scope.start), filename, label);
  } catch (e) {
    status(e.message, true);
  } finally {
    renderTable();
  }
};

function refreshPlayback() {
  tyreView?.refresh();
  tyreDistribution?.refresh();
  playback.max = state.graphs.reduce(
    (max, g) =>
      Math.max(
        max,
        ...(g.resolved || [])
          .filter((t) => !t.hidden && !t.error && t.channel?.hz)
          .map((t) => t.end - t.start),
      ),
    0,
  );
  if (document.querySelector("main").classList.contains("tyre-view"))
    playback.max = Math.max(playback.max, tyreDistribution?.duration() || 0);
  playback.time = Math.min(playback.time, playback.max);
  $("playToggle").disabled = !playback.max;
  $("playSeek").disabled = !playback.max;
  $("playSeek").max = playback.max;
  $("playSeek").value = playback.time;
  $("playTime").textContent =
    `${playback.time.toFixed(2)} / ${playback.max.toFixed(2)} s`;
  $("playToggle").textContent = playback.playing ? "일시정지" : "▶ 재생";
}
function pausePlayback() {
  videoStudio?.pause();
  playback.playing = false;
  cancelAnimationFrame(playback.frame);
  refreshPlayback();
}
function resetPlayback() {
  pausePlayback();
  playback.time = 0;
  playback.visible = false;
  refreshPlayback();
}
function paintAllPlayback() {
  videoStudio?.sync();
  refreshPlayback();
  updateMap();
  for (const g of state.graphs) {
    paintPlayback(g, playback.time);
    renderTips(g);
  }
}
function playbackFrame(now) {
  if (!playback.playing) return;
  playback.time = Math.min(
    playback.max,
    playback.time +
      ((now - playback.last) / 1000) * Number($("playSpeed").value),
  );
  playback.last = now;
  paintAllPlayback();
  if (playback.time >= playback.max) {
    pausePlayback();
    return;
  }
  playback.frame = requestAnimationFrame(playbackFrame);
}
$("playToggle").onclick = () => {
  if (playback.playing) {
    pausePlayback();
    return;
  }
  refreshPlayback();
  if (!playback.max) return;
  if (playback.time >= playback.max) playback.time = 0;
  playback.visible = true;
  playback.playing = true;
  playback.last = performance.now();
  refreshPlayback();
  playback.frame = requestAnimationFrame(playbackFrame);
};
$("playStop").onclick = () => {
  pausePlayback();
  playback.time = 0;
  playback.visible = true;
  paintAllPlayback();
};
$("playSeek").oninput = () => {
  const requestedTime = Number($("playSeek").value);
  pausePlayback();
  playback.time = requestedTime;
  playback.visible = true;
  paintAllPlayback();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && !videoDetached) pausePlayback();
});

let timer;
window.addEventListener("resize", () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    renderSections();
    if (state.autoLayout) fitGraphs();
    for (const g of state.graphs) scheduleDraw(g.id);
  }, 100);
});
// Derived analysis and viewport controls.
function selectedEntries() {
  return state.comparisonOrder
    .map((key) => {
      const [sid, lapKey] = key.split(":"),
        lid = lapKey === "null" ? null : Number(lapKey),
        session = state.sessions.find((s) => s.id === Number(sid));
      return session
        ? { key, session, lap: getLap(session, lid), lapId: lid }
        : null;
    })
    .filter((e) => e?.lap && e.session.resident !== false);
}
function refreshReference() {
  const entries = selectedEntries();
  if (!entries.some((e) => e.key === state.reference))
    state.reference = entries[0]?.key || "";
  for (const id of ["referenceLap", "sectionReferenceLap"]) {
    $(id).replaceChildren();
    for (const e of entries) {
      const o = el(
        "option",
        `${shortFilename(e.session.name)} · ${lapLabel(e.lap)}`,
      );
      o.value = e.key;
      $(id).append(o);
    }
    $(id).value = state.reference;
    $(id).disabled = !entries.length;
  }
  $("sectionDeltaGraph").disabled = !entries.length;
  updateMap();
}
function modelFor(session, lapId) {
  if (!session) return null;
  const scope = sourceScope(session, lapId);
  if (scope.error) return null;
  session.distances ||= new Map();
  const key = `${scope.start}:${scope.end}`;
  if (!session.distances.has(key))
    session.distances.set(
      key,
      distanceModel(session.data.channels, scope.start, scope.end),
    );
  return session.distances.get(key);
}
function distanceChannel(session, lapId, channel) {
  const model = modelFor(session, lapId);
  if (!model) return null;
  return {
    name: "Distance · 속도 적분 추정",
    unit: "m",
    hz: channel.hz,
    count: channel.count,
    value: (i) => model.distanceAt(i / channel.hz),
  };
}
function deltaChannel(session, lapId) {
  const entry = selectedEntries().find((e) => e.key === state.reference),
    model = modelFor(session, lapId),
    reference = entry && modelFor(entry.session, entry.lapId);
  if (!model || !reference) return null;
  const hz = 20;
  return {
    name: "Δt · 동일 적분 거리",
    unit: "s",
    hz,
    count: Math.ceil(session.duration * hz),
    value: (i) => {
      const t = i / hz,
        rt = reference.timeAt(model.distanceAt(t));
      return Number.isFinite(rt)
        ? t - model.start - (rt - reference.start)
        : NaN;
    },
  };
}
function chooseReference(key) {
  state.reference = key;
  refreshReference();
  renderSectionTimes();
  renderAllGraphs(false);
}
$("referenceLap").onchange = () => chooseReference($("referenceLap").value);
$("sectionReferenceLap").onchange = () =>
  chooseReference($("sectionReferenceLap").value);
function showDeltaGraph() {
  if (!selectedEntries().length) {
    status("비교할 랩부터 체크하세요.");
    return;
  }
  setAnalysisView(false);
  let g = tabGraphs().find((graph) =>
    graph.variables.some((v) => v.derived === "delta"),
  );
  if (!g) {
    const n = state.graphs.length;
    addGraph();
    if (state.graphs.length === n) return;
    g = state.graphs.at(-1);
  }
  g.title = "Δt · 기준 랩 대비";
  g.elements.panel.querySelector(".window-name").value = g.title;
  state.graphPage = Math.floor(tabGraphs().indexOf(g) / 7);
  g.variables = [{ name: "Δt", unit: "s", derived: "delta" }];
  g.xSpec = { name: "Distance", unit: "m", derived: "distance" };
  g.elements.axes.style.value = "line";
  g.elements.axes.equal.checked = false;
  applyAxisLayout(g);
  syncComparison();
  fitGraphs();
  status(
    "Δt: 같은 적분 거리에서 기준 랩과 경과시간 비교. +는 느림 / −는 빠름. 속도 적분 오차가 포함되며 공통 거리 밖은 표시하지 않습니다.",
  );
}
$("deltaGraph").onclick = showDeltaGraph;
$("sectionDeltaGraph").onclick = showDeltaGraph;
$("graphPrev").onclick = () => {
  state.graphPage--;
  fitGraphs();
};
$("graphNext").onclick = () => {
  state.graphPage++;
  fitGraphs();
};
function showSectionStats() {
  const rows = [];
  const threshold =
    $("brakeThreshold").value === "" ? null : Number($("brakeThreshold").value);
  for (const e of selectedEntries())
    for (const section of sectionResult(e.session, e.lapId).sections) {
      if (state.section >= 0 && !selectedSectionIds().includes(section.id))
        continue;
      rows.push({
        ...e,
        section,
        metrics: sectionMetrics(e.session.data.channels, section, threshold),
      });
    }
  const best = new Map();
  for (const r of rows)
    if (r.section.matched)
      best.set(
        r.section.id,
        Math.min(best.get(r.section.id) ?? Infinity, r.section.duration),
      );
  $("statsRows").replaceChildren();
  for (const r of rows) {
    const tr = el("tr"),
      m = r.metrics;
    for (const text of [
      `${shortFilename(r.session.name)} · ${lapLabel(r.lap)}`,
      r.section.name,
      m ? formatLapTime(r.section.duration) : "GPS 미일치",
      m
        ? "+" + (r.section.duration - best.get(r.section.id)).toFixed(3) + " s"
        : "—",
      m && Number.isFinite(m.minimum)
        ? m.minimum.toFixed(2) + " " + m.unit
        : "—",
      m && Number.isFinite(m.exit) ? m.exit.toFixed(2) + " " + m.unit : "—",
      threshold === null
        ? "임계값 미설정"
        : m?.brakeStart != null
          ? m.brakeStart.toFixed(3) + " s (" + m.brakeUnit + ")"
          : "검출 없음",
    ])
      tr.append(el("td", text));
    $("statsRows").append(tr);
  }
  if (!rows.length) {
    const tr = el("tr"),
      td = el("td", "GPS가 있는 완료 랩을 체크하세요.");
    td.colSpan = 7;
    tr.append(td);
    $("statsRows").append(tr);
  }
}
$("sectionStats").onclick = () => setAnalysisView(true);
$("brakeThreshold").oninput = showSectionStats;

let overviewSatellite = false;
function updateMap() {
  const entries = selectedEntries();
  if (!entries.length) {
    const s = currentSession();
    if (s && state.lap !== null)
      entries.push({ session: s, lapId: state.lap, lap: getLap(s, state.lap) });
  }
  const hasRTK = entries.some((e) =>
    e.session.data.channels.rtkPoints?.some(
      (p) => p.t >= e.lap.start && p.t <= e.lap.end,
    ),
  );
  const hasGPS = entries.some(
    (e) =>
      gpsPoints([...e.session.data.channels], e.lap.start, e.lap.end).length >
      1,
  );
  for (const option of $("mapSource").options)
    option.disabled =
      option.value === "gps"
        ? !hasGPS
        : option.value === "rtk"
          ? !hasRTK
          : !(hasGPS && hasRTK);
  $("mapSource").disabled = !(hasGPS || hasRTK);
  const wanted = [...$("mapSource").options].find(
    (o) => o.value === mapPreferences.source,
  );
  $("mapSource").value =
    wanted && !wanted.disabled
      ? mapPreferences.source
      : hasGPS
        ? "gps"
        : hasRTK
          ? "rtk"
          : "gps";
  $("mapSource").title =
    $("mapSource").value !== mapPreferences.source
      ? `저장된 선택: ${mapPreferences.source.toUpperCase()} · 해당 좌표가 있는 랩에서 자동 복원`
      : "지도 좌표 선택 자동 저장";
  $("satelliteColor").value = mapPreferences.color;
  const mode = $("mapSource").value;
  const tracks = entries.flatMap((e) => {
    const sources = mode === "both" ? ["gps", "rtk"] : [mode];
    return sources
      .filter(
        (source) =>
          source !== "rtk" || e.session.data.channels.rtkPoints?.length,
      )
      .map((source) => {
        const channels = [...e.session.data.channels];
        if (source === "rtk")
          channels.rtkPoints = e.session.data.channels.rtkPoints;
        const cacheKey = `map:${source}:${e.lapId}:${sessionCourse(e.session)}`;
        if (!e.session.sections.has(cacheKey))
          e.session.sections.set(
            cacheKey,
            analyzeSections(
              channels,
              e.lap,
              courseSectionProfile(sessionCourse(e.session)),
            ),
          );
        const result = e.session.sections.get(cacheKey),
          scope = sourceScope(e.session, e.lapId);
        return {
          ...result,
          dashed: source === "gps" && mode === "both",
          coordinateSource: source,
          color: lapColor(e.session, e.lapId),
          session: e.session,
          lapId: e.lapId,
          label:
            shortFilename(e.session.name) +
            " · " +
            lapLabel(e.lap) +
            " · " +
            source.toUpperCase(),
          time: scope.start + playback.time,
        };
      });
  });
  const options = {
    startGates: [
      ...new Set(
        entries.map((e) => e.session.startAlignment?.profile).filter(Boolean),
      ),
    ].map((key) => trackStartGeometry(TRACK_PROFILES[key]).gateCoordinates),
    selectedIds: selectedSectionIds(),
    visibleGates:
      state.gpsCourse === "short" ? [0, 1, 2, 3, 4, 5, 13, 14, 15, 16] : null,
    sectionEnd: sectionLast(),
    color: $("mapColor").value,
    playback: playback.visible,
    onPick: (track, point) => {
      const scope = sourceScope(track.session, track.lapId);
      pausePlayback();
      playback.time = Math.max(0, point.t - scope.start);
      playback.visible = true;
      paintAllPlayback();
    },
  };
  drawTrackMap($("trackMap"), tracks, state.section, {
    ...options,
    background: overviewSatellite,
    localOnly: true,
  });
  drawTrackMap($("workspaceMap"), tracks, state.section, {
    ...options,
    color: $("satelliteColor").value,
  });
}
function togglePinnedMap() {
  const expanded = $("mapWindow").classList.toggle("is-maximized");
  $("mapWindowMaximize").textContent = expanded ? "복원" : "크게";
  updateMap();
}
$("mapWindowMaximize").onclick = togglePinnedMap;
function setOverviewExpanded(expanded) {
  document
    .querySelector(".section-panel")
    .classList.toggle("map-expanded", expanded);
  $("mapExpand").textContent = expanded ? "지도 복원" : "지도 크게";
  $("closeOverview").hidden = !expanded;
  requestAnimationFrame(updateMap);
  if (state.autoLayout) fitGraphs();
}
$("mapColor").onchange = updateMap;
$("mapSource").onchange = () => {
  mapPreferences.source = $("mapSource").value;
  saveMapPreferences();
  updateMap();
};
$("satelliteColor").onchange = () => {
  mapPreferences.color = $("satelliteColor").value;
  saveMapPreferences();
  updateMap();
};
$("mapExpand").onclick = () =>
  setOverviewExpanded(
    !document
      .querySelector(".section-panel")
      .classList.contains("map-expanded"),
  );
$("closeOverview").onclick = () => setOverviewExpanded(false);
$("mapSettings").onclick = () => {
  overviewSatellite = !overviewSatellite;
  $("mapSettings").textContent = overviewSatellite ? "경로만 보기" : "위성지도";
  $("trackMap").mapZoom = 1;
  $("trackMap").mapCenter = null;
  updateMap();
};
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape" || document.querySelector("dialog[open]"))
      return;
    for (const g of state.graphs)
      if (g.elements.panel.classList.contains("is-maximized")) maximizeGraph(g);
    if ($("mapWindow").classList.contains("is-maximized")) togglePinnedMap();
    if (
      document
        .querySelector(".section-panel")
        .classList.contains("map-expanded")
    )
      setOverviewExpanded(false);
  },
  true,
);
$("connectMap").onclick = () => {
  const key = $("mapKey").value.trim();
  if (!key) {
    $("mapMessage").textContent = "API 키를 입력하세요.";
    return;
  }
  configureSatellite(key, updateMap, (message) => {
    $("mapMessage").textContent = message;
    status(message);
  });
  $("mapKey").value = "";
  $("mapDialog").close();
  updateMap();
};
$("disconnectMap").onclick = () => {
  configureSatellite("", updateMap, () => {});
  $("mapMessage").textContent = "yongin · 앱에 포함된 기본 지도";
  $("mapKey").value = "";
  updateMap();
};
$("saveWorkspace").onclick = async () => {
  if (loading) return;
  try {
    if (!state.sessions.length)
      throw new Error("저장할 LD 파일을 먼저 열어주세요.");
    if (state.sessions.some((s) => !s.buffer && !s.sourcePath && !s.sourceFile))
      throw new Error(
        "데모 파일은 저장 대상이 아닙니다. 데모를 닫고 실제 LD 파일을 저장하세요.",
      );
    const snapshot = {
      version: 1,
      focus: state.focus,
      lap: state.lap,
      channel: state.channel,
      gpsCourse: state.gpsCourse,
      section: state.section,
      sectionEnd: sectionLast(),
      sectionAnchor: state.sectionAnchor,
      reference: state.reference,
      video: videoStudio?.snapshot(),
      tyres: tyreView?.snapshot(),
      tyreDistribution: tyreDistribution?.snapshot(),
      videoDocked: state.videoDocked,
      videoRow: state.videoRow,
      videoBefore: state.videoBefore,
      order: state.comparisonOrder,
      graphPage: state.graphPage,
      graphTabs: state.graphTabs,
      graphTab: state.graphTab,
      mapSource: mapPreferences.source,
      satelliteColor: mapPreferences.color,
      mapRow: state.mapRow,
      collapsedSessionDates: [...collapsedSessionDates],
      mapBefore: state.mapBefore,
      autoLayout: state.autoLayout,

      mapColor: $("mapColor").value,
      brakeThreshold: $("brakeThreshold").value,
      time: playback.time,
      mapZoom: $("workspaceMap").mapZoom,
      mapCenter: $("workspaceMap").mapCenter,
      sessions: state.sessions.map((s) => ({
        id: s.id,
        name: s.name,
        bytes: s.bytes,
        analysisHash: s.analysisHash,
        analysisSettings: s.analysisSettings,
        buffer: s.sourcePath || s.sourceFile ? null : s.buffer,
        sourcePath: s.sourcePath,
        sourceFile: s.sourcePath ? null : s.sourceFile,
        metadata: sessionMetadata(s),
        duration: s.duration,
        laps: s.laps,
        rawLaps: s.rawLaps,
        alignmentMode: s.alignmentMode,
        course: sessionCourse(s),
        selected: [...s.selected],
        source: s.source,
        note: s.note,
        collapsed: s.collapsed,
      })),
      graphs: state.graphs.map((g) => ({
        id: g.id,
        tabId: g.tabId || 1,
        row: g.row,
        grid: g.grid !== false,
        placeholder: !!g.placeholder,
        title: g.title,
        variables: g.variables,
        sensorColors: !!g.sensorColors,
        xSpec: g.xSpec,
        from: g.from,
        to: g.to,
        xyView: g.xyView,
        tips: g.tips,
        hidden: g.traces.filter((t) => t.hidden).map((t) => t.key),
        style: g.elements.axes.style.value,
        equal: g.elements.axes.equal.checked,
        legendCollapsed: g.legendCollapsed,
        legendLeft: g.elements.legends.style.left,
        legendTop: g.elements.legends.style.top,
        geometry: {
          x: parseFloat(g.elements.panel.style.left) || 0,
          y: parseFloat(g.elements.panel.style.top) || 0,
          w: parseFloat(g.elements.panel.style.width) || 300,
          h: parseFloat(g.elements.panel.style.height) || 200,
        },
      })),
    };
    await workspaceStore("save", snapshot);
    status(
      "작업 저장 완료 · 원본 LD·선택 랩·축·배치·여러 데이터 팁을 이 PC에 저장했습니다. API 키는 저장하지 않습니다.",
    );
  } catch (e) {
    status("저장 실패: " + e.message, true);
  }
};
$("restoreWorkspace").onclick = async () => {
  if (loading) return;
  try {
    const saved = await workspaceStore("load");
    if (!saved || saved.version !== 1)
      throw new Error("이 화면에서 저장한 작업이 없습니다.");
    // Validate and parse before replacing the current view.
    if (
      !Array.isArray(saved.sessions) ||
      !Array.isArray(saved.graphs) ||
      saved.graphs.length > SETTINGS.maxGraphs
    )
      throw new Error("지원하지 않는 작업 형식입니다.");
    const parsed = saved.sessions.map((s) => ({
      ...s,
      data: s.buffer ? parseLD(s.buffer) : metadataData(s.metadata),
      resident: !!s.buffer,
      sections: new Map(),
      selected: new Set(s.selected),
    }));
    for (const s of parsed) {
      s.data.channels.forEach((c, i) => (c.id = i));
      s.duration = sessionDuration(s.data.channels);
      if (s.analysisSettings?.rtk?.points?.length) {
        attachRTKChannels(s);
        const speed = s.data.channels.find((c) => c.name === "Ground Speed");
        if (speed && !speed.unit)
          speed.unit = s.analysisSettings.rtk.speedUnit || "";
      }
      if (s.buffer) s.analysisHash ||= await ldFingerprint(s.buffer);
      s.analysisReady = true;
      if (s.buffer)
        applyStartAlignment(s, s.alignmentMode || "auto", s.rawLaps || s.laps);
    }
    pausePlayback();
    parsed.forEach(applyDailySetup);
    state.sessions = parsed.sort(compareSessionFiles);
    collapsedSessionDates.clear();
    for (const date of saved.collapsedSessionDates || [])
      collapsedSessionDates.add(date);
    state.graphs.forEach((g) => g.elements.panel.remove());
    state.graphs = [];
    state.focus = saved.focus;
    state.lap = saved.lap;
    state.channel = saved.channel;
    state.gpsCourse = saved.gpsCourse === "short" ? "short" : "long";
    state.section =
      Number.isInteger(saved.section) &&
      saved.section >= 0 &&
      saved.section < activeSectionIds().length
        ? saved.section
        : -1;
    state.sectionEnd = Math.max(
      state.section,
      Math.min(
        activeSectionIds().length - 1,
        saved.sectionEnd ?? state.section,
      ),
    );
    state.sectionAnchor = state.section;
    state.reference = saved.reference;
    state.videoDocked = !!saved.videoDocked;
    state.videoRow = saved.videoRow === 0 ? 0 : 1;
    state.videoBefore = saved.videoBefore ?? null;
    videoStudio?.restore(saved.video);
    tyreView?.restore(saved.tyres);
    tyreDistribution?.restore(saved.tyreDistribution);
    $("videoWindow").hidden = !state.videoDocked;
    state.comparisonOrder = saved.order;
    nextSession = Math.max(0, ...parsed.map((s) => s.id)) + 1;

    for (const session of state.sessions)
      if (protectedSessionIds().has(session.id))
        await ensureSessionLoaded(session);
    $("mapColor").value = saved.mapColor || "lap";
    $("brakeThreshold").value = saved.brakeThreshold ?? "";
    refreshSessions();
    renderFocus();
    state.graphTabs = saved.graphTabs?.length
      ? saved.graphTabs
      : [{ id: 1, name: "그래프 1" }];
    for (const stored of saved.graphs) {
      state.graphTab = stored.tabId || 1;
      addGraph(stored.variables?.[0] || { name: stored.title });
      const g = state.graphs.at(-1);
      g.id = stored.id;
      g.elements.panel.dataset.id = g.id;
      Object.assign(g, {
        title: stored.title,
        variables: stored.variables,
        sensorColors: !!stored.sensorColors,
        xSpec: stored.xSpec,
        tips: stored.tips,
        legendCollapsed: stored.legendCollapsed,
      });
      g.elements.panel.querySelector(".window-name").value = g.title;
      g.elements.axes.style.value = stored.style;
      g.elements.axes.equal.checked = stored.equal;
    }
    nextGraph = Math.max(0, ...state.graphs.map((g) => g.id)) + 1;
    syncComparison();
    state.graphs.forEach((g, i) => {
      const v = saved.graphs[i];
      g.row = v.row === 1 ? 1 : v.row === 0 ? 0 : i % 2;
      g.grid = v.grid !== false;
      g.placeholder = !!v.placeholder;
      g.from = v.from;
      g.to = v.to;
      g.xyView = v.xyView;
      g.traces.forEach((t) => (t.hidden = v.hidden.includes(t.key)));
      if (v.legendLeft) g.elements.legends.style.left = v.legendLeft;
      if (v.legendTop) g.elements.legends.style.top = v.legendTop;
      renderGraph(g);
    });
    state.graphTab = saved.graphTab || 1;
    renderGraphTabs();
    if (["gps", "rtk", "both"].includes(saved.mapSource))
      mapPreferences.source = saved.mapSource;
    if (["lap", "speed", "brake"].includes(saved.satelliteColor))
      mapPreferences.color = saved.satelliteColor;
    saveMapPreferences();
    state.graphPage = saved.graphPage || 0;
    state.mapRow = saved.mapRow === 0 ? 0 : 1;
    state.mapBefore = saved.mapBefore ?? null;
    fitGraphs();
    $("workspaceMap").mapZoom = saved.mapZoom || 1;
    $("workspaceMap").mapCenter = saved.mapCenter || null;
    playback.time = saved.time || 0;
    playback.visible = true;
    updateTargets();
    updateMap();
    status("작업 불러오기 완료 · 위성지도 키는 필요할 때 다시 입력하세요.");
  } catch (e) {
    status("불러오기 실패: " + e.message, true);
  }
};

refreshSessions();
renderFocus();
channelInfo();
refreshPlayback();

$("workspaceEmpty")?.remove();
board.attach($("mapWindow"), { x: 0, y: 0, w: 300, h: 200 });
for (let i = 1; i <= 3; i++) addGraph({ name: "Plot " + i, unit: "" });
fitGraphs();

function renderSectionTimes() {
  const table = $("sectionTimesTable");
  if (!table) return;
  table.replaceChildren();
  const entries = selectedEntries();
  const referenceIndex = entries.findIndex((e) => e.key === state.reference);
  const head = el("thead"),
    header = el("tr");
  header.append(el("th", "섹션"));
  for (const e of entries) {
    const th = el(
      "th",
      shortFilename(e.session.name) +
        " · " +
        lapLabel(e.lap) +
        (e.lap.partialEnd ? " (로그 끝 / 미완료)" : ""),
    );
    if (e.key === state.reference) th.append(el("span", " · 기준"));
    th.title = e.session.name;
    th.style.color = lapColor(e.session, e.lapId);
    header.append(th);
  }
  head.append(header);
  table.append(head);
  const body = el("tbody"),
    results = entries.map((e) => sectionResult(e.session, e.lapId));
  if (!entries.length) {
    const row = el("tr");
    row.append(el("td", "왼쪽에서 비교할 랩을 체크하세요."));
    body.append(row);
  } else
    for (let i = 0; i < activeSectionIds().length; i++) {
      const row = el("tr");
      if (state.section >= 0 && i >= state.section && i <= sectionLast())
        row.classList.add("selected-section-row");
      row.append(
        el(
          "th",
          sectionIdLabel(activeSectionIds()[i]) +
            (i === 0
              ? " · 랩 시작부터"
              : i === activeSectionIds().length - 1
                ? " · 랩 끝까지"
                : ""),
        ),
      );
      const values = results.map((r) => {
        const section = r.sections.find((s) => s.id === activeSectionIds()[i]);
        return section?.matched ? section.duration : NaN;
      });
      const best = Math.min(...values.filter(Number.isFinite));
      for (const [index, value] of values.entries()) {
        const cell = el(
          "td",
          Number.isFinite(value) ? formatLapTime(value) : "—",
        );
        if (!Number.isFinite(value))
          cell.title =
            "이 코스에 없는 섹션, 실제 선분 교차 미검출 또는 Ground Speed 결측입니다. 최근접점으로 대체하지 않습니다.";
        if (Number.isFinite(value) && Math.abs(value - best) < 1e-7)
          cell.classList.add("best-section-time");
        appendSectionDelta(
          cell,
          value,
          values[referenceIndex],
          index === referenceIndex,
        );
        row.append(cell);
      }
      body.append(row);
    }
  if (entries.length) {
    const row = el("tr");
    row.className = "section-total";
    row.append(
      el("th", state.section < 0 ? "합계" : sectionRangeLabel() + " 합계"),
    );
    const sumIds =
      state.section < 0 ? activeSectionIds() : selectedSectionIds();
    const totals = results.map((r) => {
      const list = sumIds.map((id) => r.sections.find((s) => s.id === id));
      return list.every((s) => s?.matched)
        ? list.reduce((sum, s) => sum + s.duration, 0)
        : NaN;
    });
    for (const [index, value] of totals.entries()) {
      const cell = el(
        "td",
        Number.isFinite(value) ? formatLapTime(value) : "—",
      );
      appendSectionDelta(
        cell,
        value,
        totals[referenceIndex],
        index === referenceIndex,
      );
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
}
function setAnalysisView(times) {
  document.querySelector("main").classList.remove("tyre-view");
  $("tyreView").hidden = true;
  $("showTyres").classList.remove("active");
  $("showTyres").setAttribute("aria-pressed", "false");
  videoStudio?.stop();
  document.querySelector("main").classList.remove("video-view");
  $("videoView").hidden = true;
  $("showVideo").classList.remove("active");
  $("showVideo").setAttribute("aria-pressed", "false");
  $("workspace").append($("videoWindow"));
  $("videoWindow").hidden = !state.videoDocked;
  $("videoWindow").classList.remove("is-maximized");

  for (const g of state.graphs)
    if (g.elements.panel.classList.contains("is-maximized")) maximizeGraph(g);
  if ($("mapWindow").classList.contains("is-maximized")) togglePinnedMap();
  setOverviewExpanded(false);
  document.querySelector("main").classList.toggle("times-view", times);
  $("sectionTimesView").hidden = !times;
  $("showPlots").classList.toggle("active", !times);
  $("showSectionTimes").classList.toggle("active", times);
  $("showPlots").setAttribute("aria-pressed", String(!times));
  $("showSectionTimes").setAttribute("aria-pressed", String(times));
  if (times) {
    pausePlayback();
    renderSectionTimes();
  } else
    requestAnimationFrame(() => {
      fitGraphs();
      renderAllGraphs();
      updateMap();
    });
}
$("showPlots").onclick = () => setAnalysisView(false);
$("showSectionTimes").onclick = () => setAnalysisView(true);

function appendSectionDelta(cell, value, reference, isReference) {
  const valid = Number.isFinite(value) && Number.isFinite(reference);
  const difference = valid ? value - reference : NaN;
  const rounded = Math.round(difference * 1000) / 1000;
  const text = !valid
    ? "Δ —"
    : isReference
      ? "기준"
      : rounded === 0
        ? "±0.000 s 동일"
        : `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(3)} s ${rounded > 0 ? "느림" : "빠름"}`;
  const badge = el("span", text, "section-delta");
  badge.dataset.delta = valid ? String(difference) : "";
  if (rounded > 0) badge.classList.add("slower");
  if (rounded < 0) badge.classList.add("faster");
  cell.append(badge);
}

function sectionLast() {
  return state.section < 0
    ? -1
    : Math.max(state.section, state.sectionEnd ?? state.section);
}
function sectionRangeLabel() {
  const ids = activeSectionIds();
  return state.section < 0
    ? "전체 랩"
    : `${sectionIdLabel(ids[state.section])} ~ ${sectionIdLabel(ids[sectionLast()])} · ${sectionLast() - state.section + 1}개 섹션`;
}
function setSectionRange(from, to, anchor = from) {
  const a = Math.max(
      0,
      Math.min(activeSectionIds().length - 1, Math.min(from, to)),
    ),
    b = Math.max(
      0,
      Math.min(activeSectionIds().length - 1, Math.max(from, to)),
    );
  if (
    activeSectionIds()
      .slice(a, b + 1)
      .some((id) => !sectionAllowed(id))
  ) {
    status(
      "선택 범위에 롱/숏 공통이 아닌 구간이 있습니다. 같은 코스의 랩만 선택하거나 공통 구간을 선택하세요.",
      true,
    );
    renderSections();
    return;
  }
  state.section = a;
  state.sectionEnd = b;
  state.sectionAnchor = anchor;
  state.page = 0;
  renderSections();
  renderAllGraphs(true);
  renderTable();
}
function sessionCourse(s) {
  return s.course || s.startAlignment?.profile || "long";
}
function activeSectionIds() {
  return state.gpsCourse === "short" ? SHORT_SECTION_IDS : LONG_SECTION_IDS;
}
function sectionIdLabel(id) {
  return id === 16 ? "5끝→14시작" : `${id + 1}번`;
}
function selectedSectionIds() {
  return state.section < 0
    ? []
    : activeSectionIds().slice(state.section, sectionLast() + 1);
}
function sectionAllowed(id) {
  const entries = selectedEntries();
  if (id === 16)
    return (
      state.gpsCourse === "short" &&
      (!entries.length ||
        entries.some((e) => sessionCourse(e.session) === "short"))
    );
  return entries.every((e) =>
    courseSectionProfile(sessionCourse(e.session)).ids.includes(id),
  );
}
$("gpsCourse").onchange = () => {
  state.gpsCourse = $("gpsCourse").value;
  state.section = -1;
  state.sectionEnd = -1;
  state.sectionAnchor = -1;
  renderSections();
  renderAllGraphs(true);
  renderTable();
};
$("sectionFrom").onchange = () => {
  const from = Number($("sectionFrom").value);
  setSectionRange(from, Math.max(from, Number($("sectionTo").value)));
};
$("sectionTo").onchange = () => {
  const to = Number($("sectionTo").value);
  setSectionRange(Math.min(to, Number($("sectionFrom").value)), to);
};

function applyStartAlignment(
  session,
  mode,
  rawLaps = session.rawLaps || session.laps,
) {
  session.rawLaps = rawLaps.map((l) => ({ ...l }));
  session.alignmentMode = mode;
  session.startAlignment = alignLapStarts(
    session.data.channels,
    session.rawLaps,
    session.duration,
    mode,
  );
  session.course =
    session.startAlignment.profile ||
    session.course ||
    (mode === "short" ? "short" : "long");
  session.laps = session.startAlignment.laps;
  session.sections.clear();
  session.distances = new Map();
}
$("startAlignmentMode").onchange = () => {
  const s = currentSession();
  if (!s) return;
  pausePlayback();
  applyStartAlignment(s, $("startAlignmentMode").value);
  syncComparison();
  renderFocus();
  status(s.startAlignment.note);
};

videoStudio = createVideoStudio({
  color: e => lapColor(e.session, e.lapId),
  temperatureRange: () => tyreView?.snapshot(),
  distance: (e, time) => {
    const c = courseAxisChannel(e.session, e.lapId, {hz: 100, count: 1});
    return c ? c.value(time * c.hz) : NaN;
  },
  course: (e) => sessionCourse(e.session),
  entries: selectedEntries,
  scope: (e) => sourceScope(e.session, e.lapId),
  label: (e) => shortFilename(e.session.name) + " · " + lapLabel(e.lap),
  time: () => playback.time,
  playing: () => playback.playing,
  rate: () => Number($("playSpeed").value),
  pause: pausePlayback,
  seek: (time) => {
    playback.time = Math.max(0, Math.min(playback.max, time));
    playback.visible = true;
    paintAllPlayback();
  },
});
board.attach($("videoWindow"), { x: 0, y: 0, w: 300, h: 200 });
function showVideoView() {
  setAnalysisView(false);
  videoStudio.stop();
  document.querySelector("main").classList.add("video-view");
  $("videoView").hidden = false;
  $("videoPageHost").append($("videoWindow"));
  $("videoWindow").hidden = false;
  $("showPlots").classList.remove("active");
  $("showPlots").setAttribute("aria-pressed", "false");
  $("showVideo").classList.add("active");
  $("showVideo").setAttribute("aria-pressed", "true");
  videoStudio.refresh();
}
$("showVideo").onclick = showVideoView;
$("videoSettings").onclick = showVideoView;
$("detachVideoComparison").disabled = !window.ldPlotWindows;
$("detachVideoComparison").onclick = async () => {
  $("videoCompareMode").value="compare";
  videoStudio.sync();
  try {await window.ldPlotWindows.open(-2);videoDetached=true;} catch(e) {status("영상 창 열기 실패: "+e.message);}
};
function dockVideo(replace) {
  if (replace) {
    const graph = state.graphs.find((g) =>
      g.variables.some((v) => /throttle/i.test(v.name)),
    );
    if (graph) {
      state.videoRow = graph.row;
      state.videoBefore = String(
        state.graphs[state.graphs.indexOf(graph) + 1]?.id ?? "map",
      );
      removeGraph(graph.id);
    }
  }
  state.videoDocked = true;
  setAnalysisView(false);
  fitGraphs();
  videoStudio.sync();
}
$("dockVideo").onclick = () => dockVideo(false);
$("replaceThrottleVideo").onclick = () => dockVideo(true);
$("closeVideoWindow").onclick = () => {
  videoStudio.stop();
  state.videoDocked = false;
  setAnalysisView(false);
  fitGraphs();
};

// Tyre view uses the same lap/section origin and playback cursor as the plots.
tyreView = createTyreView({
  graph: async (wheel, entry, options = {}) => {
    if (!entry) return status("타이어 온도를 볼 랩을 먼저 선택하세요.", true);
    const channels = tyreChannels(entry.session.data.channels, wheel);
    if (!channels.length) return status("해당 타이어의 온도 채널이 없습니다.", true);

    state.focus = entry.session.id;
    state.channel = channels[0].id;
    entry.session.selected.add(entry.lapId);
    const before = state.graphs.length;
    addGraph();
    if (state.graphs.length > before) {
      const g = state.graphs.at(-1);
      g.variables = channels.map(c => ({name:c.name,unit:c.unit}));
      g.sensorColors = true;
      g.title = wheel + " 전체 온도 센서";
      g.elements.panel.querySelector(".window-name").value = g.title;
      syncComparison();
      renderFocus();
      if (!options.detached) $("showPlots").click();
      updateTargets();
      fitGraphs();
      if (options.detached) await window.ldPlotWindows?.open(g.id);
    }

  },
  current: currentSession,
  entries: () =>
    selectedEntries().length
      ? selectedEntries()
      : tyreDistribution?.entries() || [],
  scope: (e) => sourceScope(e.session, e.lapId),
  label: (e) => shortFilename(e.session.name) + " · " + lapLabel(e.lap),
  time: () => playback.time,
});
$("showTyres").onclick = () => {
  setAnalysisView(false);
  document.querySelector("main").classList.add("tyre-view");
  $("tyreView").hidden = false;
  $("showPlots").classList.remove("active");
  $("showPlots").setAttribute("aria-pressed", "false");
  $("showTyres").classList.add("active");
  $("showTyres").setAttribute("aria-pressed", "true");
  tyreView.refresh();
  tyreDistribution?.refresh();
};

function courseAxisChannel(session, lapId, channel) {
  const result = sectionResult(session, lapId),
    lap = getLap(session, lapId),
    profile = TRACK_PROFILES[sessionCourse(session)];
  if (!lap || !profile || !result.points.length) return null;
  result.courseDistance ||= courseDistanceModel(
    profile,
    result,
    lap,
    session.data.channels,
  );
  return {
    name: "Course Distance · JSON/GPS",
    unit: "m",
    hz: channel.hz,
    count: channel.count,
    value: (i) => result.courseDistance.distanceAt(i / channel.hz),
  };
}

tyreDistribution = createTyreDistribution({
  overlays: selectedEntries,
  color: (e) => lapColor(e.session, e.lapId),
  time: () => playback.time,
  reference: () => $("tyreLap").value,
  ensure: ensureSessionLoaded,
  used: recordLapUse,
  changed: () => {
    refreshPlayback();
    renderFocus();
    persistFileAnalyses();
  },
  course: (e) => sessionCourse(e.session),
  distance: (e, c) => courseAxisChannel(e.session, e.lapId, c),
  sessions: () => state.sessions,
  entries: selectedEntries,
  scope: (e) => sourceScope(e.session, e.lapId),
  label: (e) => shortFilename(e.session.name) + " · " + lapLabel(e.lap),
  select: (session, ids) => {
    for (const s of state.sessions) s.selected.clear();
    session.selected = new Set(ids);
    state.focus = session.id;
    state.lap = ids[0];
    syncComparison();
    renderFocus();
  },
});

function analysisStatus(text) {
  let node = $("fileAnalysisStatus");
  if (!node) {
    node = document.createElement("small");
    node.id = "fileAnalysisStatus";
    node.style.display = "block";
    node.style.padding = "4px";
    $("sessionMeta").after(node);
  }
  node.textContent = text;
}
async function prepareFileAnalysis(session, file) {
  if (!session.buffer) return;
  session.analysisHash = await ldFingerprint(session.buffer);
  const pending = analysisWrites.get(session.analysisHash);
  if (pending) await pending.catch(() => {});
  let local = null,
    side = null,
    warning = "";
  try {
    local = await fileSettingStore("load", session.analysisHash);
  } catch (e) {
    warning = "내부 설정을 읽지 못했습니다.";
  }
  if (file && window.ldAnalysisFiles)
    try {
      const info = await window.ldAnalysisFiles.open(file);
      if (info.hash === session.analysisHash) {
        session.analysisToken = info.token;
        session.sourcePath = info.path;
        side = info.record;
        warning = info.warning || warning;
      }
    } catch (e) {
      warning = "LD 옆 설정에 접근하지 못해 내부 저장을 사용합니다.";
    }
  const valid = (r) =>
    r?.kind === "ld-analysis" &&
    r.version === 1 &&
    r.hash === session.analysisHash &&
    r.settings &&
    typeof r.settings === "object";
  const candidates = [local, side]
    .filter(valid)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  session.analysisSettings = candidates[0]?.settings || {};
  applyDailySetup(session);
  session.analysisState =
    warning ||
    (candidates.length ? "파일 설정 자동 복원" : "저장 설정 없음 · 기본 상태");
  await autoLoadRTK(session);
  const settings = session.analysisSettings;
  if (settings.rtk?.points?.length)
    session.data.channels.rtkPoints = settings.rtk.points;
  if (settings.groundSpeedUnit || settings.rtk?.speedUnit) {
    const speed = session.data.channels.find((c) => c.name === "Ground Speed");
    if (speed && !speed.unit)
      speed.unit = settings.groundSpeedUnit || settings.rtk.speedUnit;
  }
  if (settings.rtk?.points?.length)
    applyStartAlignment(
      session,
      settings.alignmentMode || "auto",
      session.rawLaps,
    );
  if (["auto", "long", "short", "off"].includes(settings.alignmentMode))
    applyStartAlignment(session, settings.alignmentMode, session.rawLaps);
  session.selected = new Set(
    (settings.selected || []).filter((id) =>
      session.laps.some((l) => l.id === id),
    ),
  );
}
function restoreFileView(session) {
  analysisApplying = true;
  try {
    const settings = session.analysisSettings || {},
      ts = settings.tyres || { reversed: {}, low: 20, high: 120 };
    state.gpsCourse =
      settings.gpsCourse === "short" ? "short" : sessionCourse(session);
    const maxSection = courseSectionProfile(state.gpsCourse).ids.length;
    state.section =
      Number.isInteger(settings.section) &&
      settings.section >= 0 &&
      settings.section < maxSection
        ? settings.section
        : -1;
    state.sectionEnd =
      state.section < 0
        ? -1
        : Math.max(
            state.section,
            Math.min(maxSection - 1, settings.sectionEnd ?? state.section),
          );
    state.sectionAnchor = state.section;
    tyreView?.restore({
      ...ts,
      entryKey: `${session.id}:${settings.tyreLap ?? session.selected.values().next().value ?? ""}`,
    });
    const previous = tyreDistribution?.snapshot() || {};
    tyreDistribution?.restore({
      selected: [
        ...(previous.selected || []).filter(
          (k) => !k.startsWith(session.id + ":"),
        ),
        ...(settings.distributionLaps || [])
          .filter((id) =>
            session.laps.some(
              (l) => l.id === id && !l.partialStart && !l.partialEnd,
            ),
          )
          .map((id) => `${session.id}:${id}`),
      ],
      file: String(session.id),
      axis: settings.distribution?.axis || "distance",
      chosen: settings.distribution?.chosen || {},
      bandLow: settings.distribution?.bandLow,
      bandHigh: settings.distribution?.bandHigh,
      lightBandLow: settings.distribution?.lightBandLow,
      lightBandHigh: settings.distribution?.lightBandHigh,
    });
    session.analysisReady = true;
    analysisStatus(session.analysisState || "파일별 설정 자동 저장");
  } finally {
    analysisApplying = false;
  }
}
function persistFileAnalyses() {
  scheduleLibrarySave();
  if (restoringLibrary || analysisApplying || !tyreView || !tyreDistribution)
    return;
  const tv = tyreView.snapshot(),
    dist = tyreDistribution.snapshot();
  for (const session of state.sessions) {
    if (!session.analysisHash || !session.analysisReady) continue;
    const settings = {
      ...(session.analysisSettings || {}),
      selected: [...session.selected],
      alignmentMode: session.alignmentMode,
      distributionLaps: dist.selected
        .filter((k) => k.startsWith(session.id + ":"))
        .map((k) => Number(k.split(":")[1])),
    };
    if (session.id === state.focus) {
      settings.section = state.section;
      settings.sectionEnd = state.sectionEnd;
      settings.gpsCourse = state.gpsCourse;
      settings.tyres = { reversed: tv.reversed, low: tv.low, high: tv.high };
      if (tv.entryKey?.startsWith(session.id + ":"))
        settings.tyreLap = Number(tv.entryKey.split(":")[1]);
    }
    if (String(session.id) === dist.file)
      settings.distribution = {
        axis: dist.axis,
        chosen: dist.chosen,
        bandLow: dist.bandLow,
        bandHigh: dist.bandHigh,
        lightBandLow: dist.lightBandLow,
        lightBandHigh: dist.lightBandHigh,
      };
    const signature = JSON.stringify(settings);
    if (signature === session.analysisSignature) continue;
    session.analysisSignature = signature;
    session.analysisSettings = structuredClone(settings);
    const record = {
      kind: "ld-analysis",
      version: 1,
      hash: session.analysisHash,
      filename: session.name,
      updatedAt: Date.now(),
      settings: structuredClone(settings),
    };
    if (session.id === state.focus) analysisStatus("설정 자동 저장 중…");
    const task = (analysisWrites.get(session.analysisHash) || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        let localOK = false;
        try {
          await fileSettingStore("save", session.analysisHash, record);
          localOK = true;
        } catch (e) {}
        let label = localOK
          ? "설정 자동 저장됨 · 앱 내부"
          : "자동 저장 실패 · 작업 저장을 사용하세요.";
        if (
          !session.analysisToken &&
          session.sourcePath &&
          window.ldAnalysisFiles?.openPath
        ) {
          try {
            const info = await window.ldAnalysisFiles.openPath(
              session.sourcePath,
            );
            if (info.hash === session.analysisHash)
              session.analysisToken = info.token;
          } catch {}
        }
        if (session.analysisToken && window.ldAnalysisFiles)
          try {
            await window.ldAnalysisFiles.save(session.analysisToken, record);
            label = "설정 자동 저장됨 · LD 옆 + 앱 내부";
          } catch (e) {
            label = localOK
              ? "앱 내부 저장됨 · LD 옆 저장 실패"
              : "설정 자동 저장 실패";
          }
        session.analysisState = label;
        if (!localOK && !session.analysisToken)
          session.analysisSignature = null;
        if (session.id === state.focus) analysisStatus(label);
      });
    analysisWrites.set(session.analysisHash, task);
  }
}
for (const event of ["change", "click"])
  document.addEventListener(event, () => {
    setTimeout(persistFileAnalyses, 0);
  });
window.addEventListener("pagehide", persistFileAnalyses);

runConditions = createRunConditions({
  changed: shareDailySetup,
  overrideChanged: (session, enabled) => {
    session.analysisSettings ||= {};
    session.analysisSettings.chassisOverride = enabled;
    if (!enabled) {
      const conditions = session.analysisSettings.conditions || {};
      session.analysisSettings.conditions = Object.fromEntries(
        Object.entries(conditions).filter(([key]) => !sharedSetupField(key)),
      );
      applyDailySetup(session);
    }
  },
  current: currentSession,
  save: () => {
    persistFileAnalyses();
    tyreView?.refresh();
  },
});
runConditions.refresh();

rtkPanel = createRTKPanel({
  current: currentSession,
  gps: (s) => {
    const channels = [...s.data.channels];
    return gpsPoints(channels, 0, s.duration);
  },
  apply: (s, rtk) => {
    pausePlayback();
    s.analysisSettings = {
      ...(s.analysisSettings || {}),
      rtk,
      rtkDisabled: !rtk,
    };
    if (rtk) s.analysisSettings.groundSpeedUnit = rtk.speedUnit;
    if (rtk) {
      s.data.channels.rtkPoints = rtk.points;
      const speed = s.data.channels.find((c) => c.name === "Ground Speed");
      if (speed && !speed.unit) speed.unit = rtk.speedUnit;
    } else delete s.data.channels.rtkPoints;
    attachRTKChannels(s);
    applyStartAlignment(s, s.alignmentMode || "auto", s.rawLaps);
    setFocus(s);
    syncComparison();
    persistFileAnalyses();
    status(rtk ? "RTK 좌표 적용 · 섹션/코스 거리 재계산" : "LD GPS 복원");
  },
});

renderGraphTabs();
libraryRestoreTask = restoreSessionLibrary();

window.ldPlotWindows?.onRequest(async (request) => {
  if (request.id === -2) {
    if (request.action === "closed") {videoDetached=false;return;}
    if (request.action === "play") $("playToggle").click();
    if (request.action === "video-control") {
      const ids={current:"videoLap",compare:"videoCompareLap",sync:"videoCompareSync",seek:"playSeek",speed:"playSpeed",stop:"playStop",volume0:"videoVolume0",volume1:"videoVolume1",mute0:"videoMute0",mute1:"videoMute1"};
      const control=$(ids[request.control]);
      if(control) {
        if(control.tagName==="BUTTON") control.click();
        else if(control.tagName==="SELECT") {
          if([...control.options].some(o=>o.value===request.value&&!o.disabled)) {control.value=request.value;control.dispatchEvent(new Event("change",{bubbles:true}));}
        } else if(control.type==="checkbox") {control.checked=request.value==="true";control.dispatchEvent(new Event("change",{bubbles:true}));}
        else if(Number.isFinite(Number(request.value))) {control.value=Math.max(Number(control.min)||0,Math.min(Number(control.max)||playback.max,Number(request.value)));control.dispatchEvent(new Event("input",{bubbles:true}));}
      }
    }
    videoStudio.sync();
    window.ldPlotWindows.frame({id:-2,video:videoStudio.detachedFrame(),playback:{time:playback.time,max:playback.max,playing:playback.playing,speed:$("playSpeed").value}});
    return;
  }

  if (request.id === -1) {
    if (request.action === "play") $("playToggle").click();
    tyreView.refresh(true);
    tyreDistribution.refresh(true);
    if (request.action === "tyre-select") {
      const controls = {
        seek: $("playSeek"), speed: $("playSpeed"), stop: $("playStop"),
        "color-low": $("tyreLow"), "color-high": $("tyreHigh"),
        lap: $("tyreLap"), file: $("tyreView").querySelector(".tyre-distribution .files"),
        gpsCourse: $("gpsCourse"), sectionFrom: $("sectionFrom"), sectionTo: $("sectionTo"), wholeLap: $("wholeLap"),
      };
      for (const key of ["all","none","band-low","band-high","light-low","light-high","axis"])
        controls[key] = $("tyreView").querySelector(".tyre-distribution ." + key);
      for (const wheel of ["FL","FR","RL","RR"])
        controls["sensor-" + wheel] = $("tyreView").querySelector('[data-tyre-sensor="' + wheel + '"]');
      for (const wheel of ["FL","FR","RL","RR"])
        controls["mirror-" + wheel] = $("tyreView").querySelector('[data-tyre-mirror="' + wheel + '"]');
      for (const wheel of ["FL","FR","RL","RR"])
        controls["graph-" + wheel] = $("tyreView").querySelector('[data-tyre-graph="' + wheel + '"]');
      const cohortControl = ["lap-check","all","none","band-low","band-high","light-low","light-high"].includes(request.control);
      let control = controls[request.control];
      if (request.control === "section") control = [...$("sections").querySelectorAll("button")].find(b => b.dataset.section === request.value);
      if (request.control === "lap-check") control = [...$("tyreView").querySelectorAll("[data-lap-key]")].find(c => c.dataset.lapKey === request.value);
      if (control && !control.disabled && (!cohortControl || request.file === controls.file.value)) {
        if (control.tagName === "BUTTON") {
          if (request.control.startsWith("graph-")) await control.onclick?.({detached:true});
          else await control.onclick?.(new MouseEvent("click", {shiftKey:request.shiftKey === true}));
        }
        else if (control.type === "checkbox") {
          control.checked = request.checked === true;
          await control.onchange?.call(control,new Event("change"));
        } else if (control.tagName === "SELECT") {
          if ([...control.options].some(o => o.value === request.value && !o.disabled)) {
            control.value = request.value;
            await control.onchange?.call(control,new Event("change"));
          }
        } else if (control.type === "range") {
          const time = Number(request.value);
          if (Number.isFinite(time)) {
            control.value = Math.max(0, Math.min(playback.max, time));
            await control.oninput?.call(control,new Event("input"));
          }
        } else if (control.type === "number") {
          control.value = request.value;
          await control.onchange?.call(control,new Event("change"));
        }
        tyreView.refresh(true);
        tyreDistribution.refresh(true);
        persistFileAnalyses();
      }
    }
    const clone = $("tyreView").cloneNode(true);
    clone.hidden = false;
    const originals = [...$("tyreView").querySelectorAll("input,select,button")];
    const sectionBar = document.createElement("div");
    sectionBar.className = "detached-tyre-sections";
    for (const [id,label] of [["gpsCourse","코스"],["sectionFrom","시작"],["sectionTo","끝"],["wholeLap",""]]) {
      const wrap = document.createElement("label");
      wrap.textContent = label + " ";
      const source = $(id), copy = source.cloneNode(true);
      copy.dataset.tyreControl = id;
      if (copy.tagName === "SELECT") [...copy.options].forEach(o => o.toggleAttribute("selected",o.value === source.value));
      wrap.append(copy); sectionBar.append(wrap);
    }
    const range = document.createElement("strong");
    range.textContent = sectionRangeLabel();
    sectionBar.append(range);
    clone.querySelectorAll("input,select,button").forEach((node,i) => {
      const source = originals[i];
      if (node.tagName === "SELECT") [...node.options].forEach(o => o.toggleAttribute("selected",o.value === source.value));
      if (node.tagName === "INPUT") {
        node.setAttribute("value",source.value);
        node.toggleAttribute("checked",source.checked);
      }
      let control = source.id === "tyreLap" ? "lap" : source.matches(".tyre-distribution .files") ? "file" : source.dataset.lapKey ? "lap-check" : null;
      for (const key of ["all","none","band-low","band-high","light-low","light-high","axis"])
        if (source.matches(".tyre-distribution ." + key)) control = key;
      if (["FL","FR","RL","RR"].includes(source.dataset.tyreSensor)) control = "sensor-" + source.dataset.tyreSensor;
      if (["FL","FR","RL","RR"].includes(source.dataset.tyreMirror)) control = "mirror-" + source.dataset.tyreMirror;
      if (source.id === "tyreLow") control = "color-low";
      if (source.id === "tyreHigh") control = "color-high";
      if (["FL","FR","RL","RR"].includes(source.dataset.tyreGraph)) control = "graph-" + source.dataset.tyreGraph;
      node.disabled = control ? source.disabled : true;
      if (control) node.dataset.tyreControl = control;
      if (source.validationMessage) node.dataset.validationMessage = source.validationMessage;
    });
    const gpsPanel = document.createElement("section");
    gpsPanel.className = "detached-tyre-gps";
    const map = document.createElement("img");
    map.className = "detached-tyre-track";
    map.alt = "GPS 코스와 선택 섹션 · 원래 창과 연동";
    const canvas = $("trackMap");
    if (canvas?.width && canvas?.height) map.src = canvas.toDataURL("image/png");
    const gpsControls = document.createElement("div");
    const heading = document.createElement("strong");
    heading.textContent = "GPS 섹션";
    const context = document.createElement("p");
    context.textContent = $("sectionContext").textContent;
    const buttons = $("sections").cloneNode(true);
    buttons.removeAttribute("id");
    for (const button of buttons.querySelectorAll("button")) {
      button.dataset.tyreControl = "section";
      button.value = button.dataset.section;
    }
    const help = document.createElement("small");
    help.textContent = "클릭: 한 섹션 · Shift+클릭: 연속 섹션 선택";
    const note = document.createElement("p");
    note.textContent = $("sectionNote").textContent;
    gpsControls.append(heading,context,sectionBar,buttons,help,note);
    gpsPanel.append(map,gpsControls);
    clone.prepend(gpsPanel);
    window.ldPlotWindows.frame({id:-1,title:"타이어 온도 · 셋업 비교",html:clone.outerHTML,playback:{time:playback.time,max:playback.max,playing:playback.playing,speed:$("playSpeed").value}});
    return;
  }
  const g = graphById(request.id);
  if (!g) {
    window.ldPlotWindows.frame({ id: request.id, closed: true });
    return;
  }
  if (request.action === "in" || request.action === "out")
    zoomPlot(g, request.action === "in" ? 0.8 : 1.25);
  if (request.action === "reset") {
    g.from = 0;
    g.to = null;
    g.xyView = null;
    scheduleDraw(g.id);
  }
  if (request.action === "play") $("playToggle").click();
  const canvas = document.createElement("canvas");
  Object.assign(canvas.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: request.width + "px",
    height: request.height + "px",
  });
  document.body.append(canvas);
  try {
    const resolved = g.traces.map(resolveTrace),
      plot = (g.xSpec ? drawXY : drawOverlay)(
        canvas,
        resolved,
        g.from,
        g.to,
        g.elements.axes.equal.checked,
        g.elements.axes.style.value,
        g.xyView,
        g.grid !== false,
      );
    if (playback.visible)
      paintPlayback(
        {
          ...g,
          plot,
          resolved,
          elements: {
            ...g.elements,
            canvas,
            legends: document.createElement("div"),
            readout: document.createElement("span"),
          },
        },
        playback.time,
      );
    window.ldPlotWindows.frame({
      id: g.id,
      title: g.title,
      legend: resolved.map((t) => t.label).join(" · "),
      image: canvas.toDataURL("image/png"),
    });
  } finally {
    canvas.remove();
  }
});

