const RTK_FIELDS = [
  ["speed", "속도", "km/h", 0.0036],
  ["accX", "가속도 X", "m/s²", 1],
  ["accY", "가속도 Y", "m/s²", 1],
  ["accZ", "가속도 Z", "m/s²", 1],
  ["gyroX", "자이로 X", "deg/s", 1],
  ["gyroY", "자이로 Y", "deg/s", 1],
  ["gyroZ", "자이로 Z", "deg/s", 1],
  ["hpHeight", "고도", "m", 0.001],
  ["heading", "진행 방향", "deg", 1],
  ["headVeh", "차량 방향", "deg", 1],
  ["hAcc", "수평 정확도 추정", "m", 0.001],
  ["vAcc", "수직 정확도 추정", "m", 0.001],
  ["numSV", "위성 수", "", 1],
  ["carrSoln", "해 상태", "", 1],
  ["gnssFixOk", "Fix 유효", "", 1],
  ["temp", "센서 온도", "°C", 1],
];
export function parseRTKCSV(text) {
  const lines = text
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/),
    header = lines.shift().split(","),
    idx = Object.fromEntries(header.map((v, i) => [v.trim(), i]));
  for (const name of [
    "timestamp",
    "hpLat",
    "hpLon",
    "carrSoln",
    "gnssFixOk",
    "hAcc",
  ])
    if (idx[name] === undefined) throw Error("필수 RTK 열 없음: " + name);
  const fields = RTK_FIELDS.filter((f) => idx[f[0]] !== undefined);
  const samples = [];
  let base = null,
    rows = [],
    last = -Infinity;
  for (const line of lines) {
    const c = line.split(","),
      stamp = Date.parse(c[idx.timestamp].replace(" ", "T") + "Z") / 1000;
    if (!Number.isFinite(stamp)) continue;
    if (base === null) base = stamp;
    const t = Math.round((stamp - base) * 1000) / 1000,
      lat = Number(c[idx.hpLat]),
      lon = Number(c[idx.hpLon]),
      fix = Number(c[idx.carrSoln]),
      ok = Number(c[idx.gnssFixOk]),
      acc = Number(c[idx.hAcc]) / 1000;
    if (
      t <= last ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    )
      continue;
    last = t;
    rows.push([t, lat, lon, fix, ok, acc]);
    samples.push([
      t,
      ...fields.map(([key, , unit, scale]) => {
        const raw = c[idx[key]]?.trim();
        return raw && Number.isFinite(Number(raw)) ? Number(raw) * scale : null;
      }),
    ]);
  }
  if (rows.length < 2) throw Error("RTK 좌표가 부족합니다.");
  return { base, rows, fields, samples };
}
export function rtkLookup(rows, t) {
  let a = 0,
    b = rows.length - 1;
  if (!rows.length || t < rows[0][0] || t > rows.at(-1)[0]) return null;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (rows[m][0] <= t) a = m;
    else b = m;
  }
  return Math.abs(rows[a][0] - t) <= Math.abs(rows[b][0] - t)
    ? rows[a]
    : rows[b];
}
export function estimateRTKOffset(rows, gps) {
  const moving = gps.filter((p, i) => {
      const q = gps[Math.min(i + 20, gps.length - 1)];
      return (
        q.t > p.t &&
        Math.hypot((q.lat - p.lat) * 111319, (q.lon - p.lon) * 88500) /
          (q.t - p.t) >
          5
      );
    }),
    sample = moving.filter(
      (p, i) => i % Math.max(1, Math.floor(moving.length / 70)) === 0,
    ),
    kx = 111319.49 * Math.cos(((sample[0]?.lat || 37) * Math.PI) / 180),
    dist = (p, r) =>
      Math.hypot((p.lat - r[1]) * 111319.49, (p.lon - r[2]) * kx);
  if (sample.length < 15) throw Error("LD GPS 데이터 부족");
  const candidates = new Set();
  for (const seed of [
    sample[Math.floor(sample.length * 0.25)],
    sample[Math.floor(sample.length * 0.5)],
    sample[Math.floor(sample.length * 0.75)],
  ])
    for (let i = 0; i < rows.length; i += 10) {
      const r = rows[i];
      if (r[4] === 1 && r[5] < 20 && dist(seed, r) < 25)
        candidates.add(Math.round(r[0] - seed.t));
    }
  const score = (offset) => {
    let ds = [];
    for (const p of sample) {
      const r = rtkLookup(rows, p.t + offset);
      if (r && r[4] === 1 && r[5] < 20 && Math.abs(r[0] - p.t - offset) < 0.2)
        ds.push(dist(p, r));
    }
    ds.sort((a, b) => a - b);
    return {
      offset,
      error:
        ds.length >= sample.length * 0.3
          ? ds[Math.floor(ds.length * 0.5)]
          : Infinity,
      coverage: ds.length / sample.length,
    };
  };
  let best = { error: Infinity };
  for (const offset of candidates) {
    const s = score(offset);
    if (s.error < best.error) best = s;
  }
  if (!Number.isFinite(best.error))
    throw Error("일치하는 RTK 시간 구간을 찾지 못했습니다.");
  const coarse = best.offset;
  for (let d = -1; d <= 1; d += 0.05) {
    const s = score(coarse + d);
    if (s.error < best.error) best = s;
  }
  return best;
}
export function alignRTKClockSegments(data, segments) {
  // A logger can skip wall-clock intervals. Map each verified interval separately.
  const convert = (rows) => {
    const result = [];
    for (const row of rows) {
      const utc = data.base + row[0];
      const segment = segments.find(
        (s) => utc >= s.base + s.start && utc < s.base + s.end,
      );
      if (segment) result.push([utc - segment.base, ...row.slice(1)]);
    }
    return result
      .sort((a, b) => a[0] - b[0])
      .filter((r, i, a) => !i || r[0] > a[i - 1][0]);
  };
  return {
    ...data,
    rows: convert(data.rows),
    samples: convert(data.samples || []),
  };
}
export function rtkSlice(data, offset, duration) {
  return data.rows
    .filter(
      (r) =>
        r[0] - offset >= -0.3 &&
        r[0] - offset <= duration + 0.3 &&
        r[3] === 2 &&
        r[4] === 1 &&
        Number.isFinite(r[5]) &&
        r[5] <= 1,
    )
    .map((r) => ({ t: r[0] - offset, lat: r[1], lon: r[2] }));
}
export function rtkTelemetrySlice(data, offset, duration) {
  return {
    fields: data.fields || [],
    samples: (data.samples || [])
      .filter((r) => r[0] - offset >= -0.3 && r[0] - offset <= duration + 0.3)
      .map((r) => [r[0] - offset, ...r.slice(1)]),
  };
}
export function createRTKPanel(api) {
  const root = document.createElement("details");
  root.className = "rtk-panel";
  root.innerHTML =
    '<summary>별도 GPS-RTK 연결</summary><label class="pick">RTK CSV 선택<input type="file" accept=".csv"></label><label>시간차 (CSV 경과 − LD 초)<input class="offset" type="number" step="0.01"></label><label>Ground Speed 단위 확인<select class="speed-unit"><option value="">확인 필요</option><option value="km/h">km/h</option><option value="m/s">m/s</option><option value="mph">mph</option></select></label><button class="apply" disabled>현재 LD에 적용</button><button class="original">LD GPS 사용</button><p class="rtk-status"></p>';
  document.getElementById("editRunConditions").after(root);
  const status = root.querySelector("p"),
    offset = root.querySelector(".offset"),
    apply = root.querySelector(".apply");
  let pending = null;
  root.querySelector("input[type=file]").onchange = async (e) => {
    const file = e.target.files[0],
      session = api.current();
    if (!file || !session) return;
    apply.disabled = true;
    status.textContent = "RTK 읽기 및 LD GPS 시간차 대조 중…";
    await new Promise((r) => setTimeout(r, 30));
    try {
      const data = parseRTKCSV(await file.text()),
        match = estimateRTKOffset(data.rows, api.gps(session));
      pending = { data, session, file: file.name };
      offset.value = match.offset.toFixed(2);
      root.querySelector(".speed-unit").value =
        session.data.channels.find((c) => c.name === "Ground Speed")?.unit ||
        "";
      status.textContent = `${file.name} · GPS 위치차 중앙값 ${match.error.toFixed(2)} m · 대응 ${(match.coverage * 100).toFixed(0)}%. 시간차를 확인한 뒤 적용하세요. RTK fixed / hAcc ≤ 1 m만 사용.`;
      apply.disabled = match.error > 20;
    } catch (err) {
      status.textContent = err.message;
      pending = null;
    }
    e.target.value = "";
  };
  apply.onclick = () => {
    if (!pending || pending.session !== api.current()) {
      status.textContent = "CSV를 연결할 LD를 다시 선택하세요.";
      return;
    }
    const dt = Number(offset.value);
    if (!Number.isFinite(dt) || offset.value === "") return;
    const unit = root.querySelector(".speed-unit").value;
    if (!unit) {
      status.textContent = "Ground Speed 단위가 LD에 없어 선택이 필요합니다.";
      return;
    }
    const points = rtkSlice(pending.data, dt, pending.session.duration);
    if (points.length < 20) {
      status.textContent = "해당 시간대에 유효한 fixed 좌표가 부족합니다.";
      return;
    }
    api.apply(pending.session, {
      speedUnit: unit,
      file: pending.file,
      offset: dt,
      base: pending.data.base,
      points,
      telemetry: rtkTelemetrySlice(pending.data, dt, pending.session.duration),
    });
    status.textContent = `RTK 적용 · ${points.length}개 좌표 · 빈 구간은 연결하지 않습니다.`;
  };
  root.querySelector(".original").onclick = () => {
    const s = api.current();
    if (s) {
      api.apply(s, null);
      status.textContent = "LD 원본 GPS로 복원했습니다.";
    }
  };
  return {
    refresh() {
      const s = api.current();
      if (!pending || pending.session !== s) {
        apply.disabled = true;
        status.textContent = s?.analysisSettings?.rtk
          ? `RTK 복원됨 · ${s.analysisSettings.rtk.file}`
          : s?.rtkStatus || "RTK 미연결 · LD GPS 사용";
      }
    },
  };
}

// Graph channels use a 10 Hz time grid; interpolate only adjacent valid fixes.
export function attachRTKChannels(session) {
  const channels = session.data.channels;
  for (let i = channels.length - 1; i >= 0; i--)
    if (channels[i].rtkDerived) channels.splice(i, 1);
  delete channels.rtkPoints;
  const points = session.analysisSettings?.rtk?.points;
  if (!points?.length) return;
  channels.rtkPoints = points;
  function at(t, key) {
    let a = 0,
      b = points.length - 1;
    if (t < points[a].t || t > points[b].t) return NaN;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (points[m].t <= t) a = m;
      else b = m;
    }
    const p = points[a],
      q = points[b];
    if (Math.abs(t - p.t) < 1e-7) return p[key];
    if (Math.abs(t - q.t) < 1e-7) return q[key];
    if (q.t - p.t > 0.25 || q.t <= p.t) return NaN;
    return p[key] + ((q[key] - p[key]) * (t - p.t)) / (q.t - p.t);
  }
  for (const [key, name] of [
    ["lat", "위도"],
    ["lon", "경도"],
  ]) {
    const value = (i) => at(i / 10, key);
    channels.push({
      id: channels.length,
      name: `[RTK] ${name}`,
      unit: "deg",
      hz: 10,
      count: Math.floor(session.duration * 10) + 1,
      type: "RTK · 10 Hz 보간",
      rtkDerived: true,
      value,
      raw: value,
    });
  }
  const telemetry = session.analysisSettings.rtk.telemetry;
  const samples = telemetry?.samples;
  if (!samples?.length) return;
  telemetry.fields.forEach(([key, name, unit], j) => {
    const col = j + 1;
    function value(i) {
      const t = i / 10;
      let a = 0,
        b = samples.length - 1;
      if (t < samples[a][0] || t > samples[b][0]) return NaN;
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (samples[m][0] <= t) a = m;
        else b = m;
      }
      const p = samples[a],
        q = samples[b],
        v = p[col],
        w = q[col];
      if (Math.abs(t - p[0]) < 1e-7) return Number.isFinite(v) ? v : NaN;
      if (Math.abs(t - q[0]) < 1e-7) return Number.isFinite(w) ? w : NaN;
      if (!Number.isFinite(v) || !Number.isFinite(w) || q[0] - p[0] > 0.25)
        return NaN;
      if (["numSV", "carrSoln", "gnssFixOk"].includes(key)) return v;
      const fraction = (t - p[0]) / (q[0] - p[0]);
      if (["heading", "headVeh"].includes(key))
        return (v + (((w - v + 540) % 360) - 180) * fraction + 360) % 360;
      return v + (w - v) * fraction;
    }
    channels.push({
      id: channels.length,
      name: `[RTK] ${name}`,
      unit,
      hz: 10,
      count: Math.floor(session.duration * 10) + 1,
      type: "RTK CSV · 10 Hz 보간",
      rtkDerived: true,
      value,
      raw: value,
    });
  });
}
