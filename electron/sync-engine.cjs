// 폴더 안 LD, 영상, RTK 찾아서 시간과 주행 패턴으로 싱크 맞추기

const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");
const { inspect } = require("./sync-metadata.cjs");
const median = (a) => {
  const s = [...a].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : Infinity;
};
const percentile = (a, p) =>
  [...a].sort((a, b) => a - b)[Math.floor((a.length - 1) * p)] ?? Infinity;
function correlation(p) {
  if (p.length < 20) return 0;
  let x = 0,
    y = 0,
    xx = 0,
    yy = 0,
    xy = 0;
  for (const [a, b] of p) {
    x += a;
    y += b;
    xx += a * a;
    yy += b * b;
    xy += a * b;
  }
  return (
    (xy - (x * y) / p.length) / Math.sqrt((xx - (x * x) / p.length) * (yy - (y * y) / p.length)) ||
    0
  );
}
function nearest(rows, t, tolerance = 0.2) {
  if (!rows.length || t < rows[0][0] || t > rows.at(-1)[0]) return null;
  let a = 0,
    b = rows.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (rows[m][0] <= t) a = m;
    else b = m;
  }
  const r = Math.abs(rows[a][0] - t) <= Math.abs(rows[b][0] - t) ? rows[a] : rows[b];
  return Math.abs(r[0] - t) <= tolerance ? r : null;
}
function at(c, t) {
  return c && t >= 0 && t < c.count / c.hz
    ? c.value(Math.min(c.count - 1, Math.round(t * c.hz)))
    : NaN;
}
function utcGPS(date, time) {
  const d = String(Math.round(date)).padStart(6, "0"),
    h = Math.floor(time / 10000),
    m = Math.floor(time / 100) % 100,
    s = time % 100;
  if (!Number.isFinite(time) || h > 23 || m > 59 || s < 0 || s >= 60) return NaN;
  return (
    Date.UTC(2000 + Number(d.slice(4)), Number(d.slice(2, 4)) - 1, Number(d.slice(0, 2)), h, m, 0) /
      1000 +
    s
  );
}
function utcVideo(s) {
  const m = s?.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2}(?:\.\d+)?)/);
  return m ? Date.UTC(2000 + +m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0) / 1000 + +m[6] : NaN;
}
function clockSegments(ld, filename) {
  const ch = (n) => ld.channels.find((c) => c.name === n),
    date = ch("GPS Date"),
    time = ch("GPS Time");
  if (!date || !time) return [];
  const duration = Math.min(date.count / date.hz, time.count / time.hz),
    day = path.basename(filename).match(/^(\d{4})(\d{2})(\d{2})/);
  const target = day ? Date.UTC(+day[1], +day[2] - 1, +day[3]) / 1000 : NaN,
    period = 7168 * 86400;
  const normal = (u) =>
    Number.isFinite(target) ? u + Math.round((target - u) / period) * period : u;
  const groups = [];
  for (let t = 1; t < duration - 1; t++) {
    const u = normal(utcGPS(at(date, t), at(time, t))),
      previous = normal(utcGPS(at(date, t - 1), at(time, t - 1)));
    if (!Number.isFinite(u) || Math.abs(u - previous - 1) > 0.08) continue;
    let g = groups.at(-1);
    if (!g || t - g.at(-1)[0] > 3 || Math.abs(u - t - g[0][1]) > 0.15) {
      g = [];
      groups.push(g);
    }
    g.push([t, u - t]);
  }
  return groups
    .filter((g) => g.length >= 15)
    .map((g) => ({ start: g[0][0] - 1, end: g.at(-1)[0] + 1, base: median(g.map((p) => p[1])) }));
}
function spatialScore(pairs) {
  const distances = pairs
    .map(([a, b, c, d]) =>
      Math.hypot((a - c) * 111319.49, (b - d) * 111319.49 * Math.cos((a * Math.PI) / 180)),
    )
    .filter(Number.isFinite);
  return {
    samples: distances.length,
    medianMeters: median(distances),
    p90Meters: percentile(distances, 0.9),
  };
}
function validateRTK(ld, segments, data) {
  const lat = ld.channels.find((c) => c.name === "GPS Latitude"),
    lon = ld.channels.find((c) => c.name === "GPS Longitude");
  if (!lat || !lon) return [];
  return segments.flatMap((seg) => {
    const pairs = [];
    for (let t = seg.start; t < seg.end; t += 2) {
      const r = nearest(data.rows, t + seg.base - data.base, 0.15);
      if (!r || r[3] !== 2 || r[4] !== 1 || r[5] > 1) continue;
      pairs.push([at(lat, t), at(lon, t), r[1], r[2]]);
    }
    const q = spatialScore(pairs);
    return q.samples >= 20 && q.medianMeters < 8 && q.p90Meters < 25 ? [{ ...seg, ...q }] : [];
  });
}
function gpsMatch(ld, segments, v) {
  const raw = v.tracks.find((t) => t.codec === "gpmd")?.gps || [];
  const gps = raw.filter(
    (p) =>
      p.speed > 5 &&
      Number.isFinite(utcVideo(p.utc)) &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon),
  );
  if (gps.length < 30) return [];
  const base = median(gps.map((p) => utcVideo(p.utc) - p.t));
  if (median(gps.map((p) => Math.abs(utcVideo(p.utc) - p.t - base))) > 0.2) return [];
  const lat = ld.channels.find((c) => c.name === "GPS Latitude"),
    lon = ld.channels.find((c) => c.name === "GPS Longitude");
  if (!lat || !lon) return [];
  return segments.flatMap((seg) => {
    const initial = base - seg.base,
      points = gps.filter((p) => p.t + initial > seg.start && p.t + initial < seg.end);
    if (points.length < 30) return [];
    const subset = points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 250)) === 0);
    const score = (shift) =>
      spatialScore(
        subset.map((p) => [
          at(lat, p.t + initial + shift),
          at(lon, p.t + initial + shift),
          p.lat,
          p.lon,
        ]),
      );
    let best = { shift: 0, ...score(0) };
    for (let shift = -2; shift <= 2; shift += 0.05) {
      const q = score(shift);
      if (q.medianMeters < best.medianMeters) best = { shift, ...q };
    }
    if (
      best.samples < 30 ||
      best.medianMeters > 8 ||
      best.p90Meters > 25 ||
      Math.abs(best.shift) > 1.95
    )
      return [];
    const offset = initial + best.shift;
    return [
      {
        path: v.file,
        duration: v.durationSeconds,
        ldOffset: offset,
        ldStart: Math.max(seg.start, offset),
        ldEnd: Math.min(seg.end, offset + v.durationSeconds),
        source: "gps-utc",
        method: "GPS UTC and trajectory validation",
        validation: best,
      },
    ];
  });
}
function fitSignal(signal, reference, initial, minShift, maxShift) {
  if (signal.length < 100 || reference.length < 100) return null;
  const step = reference[1][0] - reference[0][0],
    start = reference[0][0];
  const regular =
    step > 0 && reference.every((p, i) => Math.abs(p[0] - (start + i * step)) < 0.001);
  const lookup = (t) => {
    if (!regular) return nearest(reference, t, 0.2);
    const i = Math.round((t - start) / step),
      p = reference[i];
    return p && t >= start && t <= reference.at(-1)[0] && Math.abs(p[0] - t) <= 0.2 ? p : null;
  };
  const score = (shift) => {
    const p = [],
      thirds = [[], [], []],
      lo = signal[0][0],
      span = signal.at(-1)[0] - lo;
    for (const a of signal) {
      const b = lookup(a[0] + initial + shift);
      if (b && Number.isFinite(a[1]) && Number.isFinite(b[1])) {
        const pair = [a[1], b[1]];
        p.push(pair);
        thirds[Math.min(2, Math.floor(((a[0] - lo) / Math.max(span, 1)) * 3))].push(pair);
      }
    }
    return {
      r: correlation(p),
      n: p.length,
      thirds: thirds.map((p) => ({ r: correlation(p), n: p.length })),
    };
  };
  const candidates = [];
  for (let shift = minShift; shift <= maxShift; shift += 1)
    candidates.push({ shift, ...score(shift) });
  candidates.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  let best = candidates[0];
  const center = best.shift;
  for (let shift = center - 1; shift <= center + 1; shift += 0.05) {
    const q = score(shift);
    if (Math.abs(q.r) > Math.abs(best.r)) best = { shift, ...q };
  }
  best.runner = candidates.find((c) => Math.abs(c.shift - best.shift) > 10)?.r || 0;
  best.accepted =
    best.n >= 100 &&
    Math.abs(best.r) > 0.97 &&
    Math.abs(best.r) - Math.abs(best.runner) > 0.12 &&
    best.thirds.filter((q) => q.n >= 30 && Math.abs(q.r) > 0.94).length >= 2 &&
    best.shift > minShift + 0.5 &&
    best.shift < maxShift - 0.5;
  return best;
}
function imuMatch(ld, v, duration) {
  const raw = v.tracks.find((t) => t.codec === "gpmd")?.imu || [];
  const lat = ld.channels.find((c) => c.name === "G Force Lat"),
    lon = ld.channels.find((c) => c.name === "G Force Long");
  if (!lat || !lon || raw.length < 100) return [];
  const samples = [];
  for (let i = 0; i + 9 < raw.length; i += 10) {
    const a = raw.slice(i, i + 10);
    samples.push(Array.from({ length: 4 }, (_, k) => a.reduce((s, p) => s + p[k], 0) / a.length));
  }
  const reference = [];
  for (let t = 0; t < duration; t += 0.1) reference.push([t, at(lat, t)]);
  let best;
  for (let axis = 1; axis <= 3; axis++) {
    const fit = fitSignal(
      samples.map((p) => [p[0], p[axis]]),
      reference,
      0,
      -v.durationSeconds + 100,
      duration - 100,
    );
    if (fit && (!best || Math.abs(fit.r) > Math.abs(best.r))) best = { ...fit, axis };
  }
  if (!best?.accepted) return [];
  let long = 0,
    longAxis = 0;
  for (let axis = 1; axis <= 3; axis++) {
    if (axis === best.axis) continue;
    const pairs = samples
      .map((p) => [p[axis], at(lon, p[0] + best.shift)])
      .filter((p) => p.every(Number.isFinite));
    const r = Math.abs(correlation(pairs));
    if (r > long) {
      long = r;
      longAxis = axis;
    }
  }
  if (long < 0.9) return [];
  const clips = [];
  for (let start = 0; start < v.durationSeconds; start += 60) {
    const end = Math.min(v.durationSeconds, start + 60),
      points = samples.filter(
        (p) =>
          p[0] >= start && p[0] < end && p[0] + best.shift >= 0 && p[0] + best.shift < duration,
      );
    if (points.length < 20) continue;
    const lateral = Math.abs(
        correlation(points.map((p) => [p[best.axis], at(lat, p[0] + best.shift)])),
      ),
      longitudinal = Math.abs(
        correlation(points.map((p) => [p[longAxis], at(lon, p[0] + best.shift)])),
      );
    if (lateral < 0.9 || longitudinal < 0.85) continue;
    const clip = {
      path: v.file,
      duration: v.durationSeconds,
      ldOffset: best.shift,
      ldStart: Math.max(0, best.shift + start),
      ldEnd: Math.min(duration, best.shift + end),
      source: "gopro-pattern",
      method: "Two-axis acceleration; alternative-offset rejection and 60-second window validation",
      validation: {
        ...best,
        longitudinalCorrelation: long,
        windowLateral: lateral,
        windowLongitudinal: longitudinal,
      },
    };
    const last = clips.at(-1);
    if (last && Math.abs(last.ldEnd - clip.ldStart) < 0.001) last.ldEnd = clip.ldEnd;
    else clips.push(clip);
  }
  return clips;
}
function quaternionSignal(v) {
  const samples = v.tracks.find((t) => t.codec === "djmd")?.quaternions || [],
    out = [];
  for (let i = 5; i < samples.length; i += 5) {
    const p = samples[i - 5],
      q = samples[i],
      dt = q[0] - p[0];
    if (dt <= 0 || dt > 0.7) continue;
    const a = p.slice(1),
      sign = a.reduce((s, x, k) => s + x * q[k + 1], 0) < 0 ? -1 : 1,
      b = q.slice(1).map((x) => x * sign);
    if (Math.abs(Math.hypot(...a) - 1) > 0.05 || Math.abs(Math.hypot(...b) - 1) > 0.05) continue;
    const dx = b[0] * a[3] - b[3] * a[0] - b[1] * a[2] + b[2] * a[1],
      dy = b[1] * a[3] - b[3] * a[1] - b[2] * a[0] + b[0] * a[2],
      dz = b[2] * a[3] - b[3] * a[2] - b[0] * a[1] + b[1] * a[0];
    out.push([(p[0] + q[0]) / 2, (((Math.hypot(dx, dy, dz) * 2) / dt) * 180) / Math.PI]);
  }
  return out;
}
function djiMatch(v, rtk, segments) {
  const index = rtk.fields.findIndex((f) => f[0] === "gyroZ") + 1;
  if (!index) return [];
  const reference = rtk.samples
    .filter((r) => Number.isFinite(r[index]))
    .map((r) => [r[0], Math.abs(r[index])]);
  const initial = Date.parse(v.creationRawAsUTC) / 1000 - rtk.base;
  if (!Number.isFinite(initial)) return [];
  const fit = fitSignal(quaternionSignal(v), reference, initial, -180, 180);
  if (
    !fit ||
    fit.r <= 0.94 ||
    fit.n < 200 ||
    fit.r - Math.abs(fit.runner) <= 0.15 ||
    Math.abs(fit.shift) >= 179 ||
    fit.thirds.filter((q) => q.n >= 100 && q.r > 0.85).length < 2
  )
    return [];
  return segments.flatMap((seg) => {
    const offset = rtk.base + initial + fit.shift - seg.base,
      start = Math.max(seg.start, offset),
      end = Math.min(seg.end, offset + v.durationSeconds);
    return end - start >= 30
      ? [
          {
            path: v.file,
            duration: v.durationSeconds,
            ldOffset: offset,
            ldStart: start,
            ldEnd: end,
            source: "dji-rtk",
            method: "DJI rotation / RTK gyro, LD / RTK GPS trajectory",
            validation: fit,
            rtkPath: rtk.path,
          },
        ]
      : [];
  });
}
async function atomicJSON(filename, value) {
  const temp = filename + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(temp, JSON.stringify(value, null, 2), { flag: "wx" });
    await fs.rename(temp, filename);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
async function scan(root) {
  const files = [];
  async function walk(dir) {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (
        e.isSymbolicLink() ||
        e.name.startsWith(".") ||
        e.name === "$RECYCLE.BIN" ||
        e.name === "System Volume Information"
      )
        continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.(ld|mp4|csv)$/i.test(p)) files.push(p);
      if (files.length > 20000) throw Error("Too many files. Select a smaller date folder.");
    }
  }
  await walk(root);
  return files;
}
async function fingerprint(filename) {
  const f = await fs.open(filename, "r");
  try {
    const stat = await f.stat(),
      hash = crypto.createHash("sha256");
    hash.update(String(stat.size));
    for (const pos of [
      ...new Set([
        0,
        Math.max(0, Math.floor(stat.size / 2) - 32768),
        Math.max(0, stat.size - 65536),
      ]),
    ]) {
      const b = Buffer.alloc(Math.min(65536, stat.size - pos));
      await f.read(b, 0, b.length, pos);
      hash.update(b);
    }
    return { size: stat.size, sampleHash: hash.digest("hex") };
  } finally {
    await f.close();
  }
}
function portable(record, base) {
  return {
    ...record,
    ldPath: path.relative(base, record.ldPath),
    clips: record.clips.map((c) => ({
      ...c,
      path: path.relative(base, c.path),
      rtkPath: c.rtkPath ? path.relative(base, c.rtkPath) : undefined,
    })),
    rtkSync: record.rtkSync
      ? { ...record.rtkSync, path: path.relative(base, record.rtkSync.path) }
      : undefined,
  };
}
function expandRecord(record, base) {
  return {
    ...record,
    ldPath: path.resolve(base, record.ldPath),
    clips: record.clips.map((c) => ({ ...c, path: path.resolve(base, c.path) })),
    rtkSync: record.rtkSync
      ? { ...record.rtkSync, path: path.resolve(base, record.rtkSync.path) }
      : undefined,
  };
}
async function run(root, progress = () => {}, options = {}) {
  root = path.resolve(root);
  let inventory = await scan(root);
  if (options.onlyFiles) inventory = inventory.filter((f) => options.onlyFiles.includes(f));
  const cacheDir = options.outputRoot
    ? path.resolve(options.outputRoot)
    : path.join(root, ".racing-sync");
  await fs.mkdir(cacheDir, { recursive: true });
  const { parseLD } = await import(
    pathToFileURL(path.join(__dirname, "../src/features/ld-parser.js"))
  );
  const { parseRTKCSV } = await import(
    pathToFileURL(path.join(__dirname, "../src/features/rtk.js"))
  );
  const videos = [],
    rtks = [],
    report = { version: 1, root, created: new Date().toISOString(), files: [], records: [] };
  for (const filename of inventory.filter((f) => /\.csv$/i.test(f))) {
    try {
      const h = await fs.open(filename);
      let head;
      try {
        const b = Buffer.alloc(4096);
        const r = await h.read(b, 0, 4096, 0);
        head = b.subarray(0, r.bytesRead).toString();
      } finally {
        await h.close();
      }
      if (
        !["timestamp", "hpLat", "hpLon", "carrSoln", "gnssFixOk", "hAcc"].every((k) =>
          head.split(/\r?\n/)[0].includes(k),
        )
      )
        continue;
      progress({ message: "RTK: " + path.basename(filename) });
      if ((await fs.stat(filename)).size > 128 * 1024 ** 2) throw Error("RTK CSV exceeds 128 MB");
      const d = parseRTKCSV(await fs.readFile(filename, "utf8"));
      rtks.push({ ...d, path: filename });
      report.files.push({
        path: filename,
        type: "RTK CSV",
        status: "read",
        samples: d.rows.length,
      });
    } catch (e) {
      report.files.push({ path: filename, type: "CSV", status: "error", reason: e.message });
    }
  }
  for (const filename of inventory.filter((f) => /\.mp4$/i.test(f))) {
    progress({ message: "영상 메타데이터: " + path.basename(filename) });
    try {
      const identity = await fingerprint(filename),
        key = identity.sampleHash,
        cache = path.join(cacheDir, key + ".metadata.json");
      let v;
      try {
        v = JSON.parse(await fs.readFile(cache, "utf8"));
        if (v.schema !== 1) throw Error("old");
      } catch {
        v = { ...inspect(filename), schema: 1 };
        await atomicJSON(cache, v);
      }
      v = { ...v, file: filename, identity };
      videos.push(v);
      report.files.push({
        path: filename,
        type: v.tracks.some((t) => t.codec === "gpmd")
          ? "GoPro GPMF"
          : v.tracks.some((t) => t.codec === "djmd")
            ? "DJI metadata"
            : "MP4",
        status: v.tracks.some((t) => ["gpmd", "djmd"].includes(t.codec)) ? "read" : "unsupported",
        duration: v.durationSeconds,
      });
    } catch (e) {
      report.files.push({ path: filename, type: "MP4", status: "error", reason: e.message });
    }
  }
  const historical = require("../src/video-sync.json");
  for (const filename of inventory.filter((f) => /\.ld$/i.test(f))) {
    progress({ message: "LD 동기화: " + path.basename(filename) });
    try {
      if ((await fs.stat(filename)).size > 512 * 1024 ** 2) throw Error("LD exceeds 512 MB");
      const b = await fs.readFile(filename),
        hash = crypto.createHash("sha256").update(b).digest("hex"),
        ld = parseLD(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      const duration = Math.max(
          ...ld.channels
            .filter((c) => Number.isFinite(c.hz) && c.hz > 0)
            .map((c) => c.count / c.hz),
        ),
        segments = clockSegments(ld, filename),
        dest = options.outputRoot
          ? path.join(cacheDir, hash + ".sync.json")
          : filename.replace(/\.ld$/i, ".sync.json");
      let previous;
      try {
        const p = JSON.parse(await fs.readFile(dest, "utf8"));
        if (
          p.kind !== "ld-video-sync" ||
          p.version !== 1 ||
          p.ldHash !== hash ||
          !Array.isArray(p.clips)
        )
          throw Error(
            "Existing sync file belongs to another LD or has an unsupported format. It was not overwritten.",
          );
        previous = expandRecord(p, path.dirname(dest));
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      const record = {
        kind: "ld-video-sync",
        version: 1,
        ldPath: filename,
        ldHash: hash,
        duration,
        clockSegments: segments,
        clips: [],
        candidates: [],
      };
      const goodRTK = rtks
        .map((r) => ({ data: r, segments: validateRTK(ld, segments, r) }))
        .filter((r) => r.segments.length);
      goodRTK.sort(
        (a, b) =>
          b.segments.reduce((s, x) => s + x.samples, 0) -
          a.segments.reduce((s, x) => s + x.samples, 0),
      );
      if (goodRTK.length === 1)
        record.rtkSync = {
          path: goodRTK[0].data.path,
          base: goodRTK[0].data.base,
          segments: goodRTK[0].segments,
        };
      else if (goodRTK.length > 1)
        record.candidates.push({
          reason: "Multiple RTK files overlap; select one date/session folder.",
        });
      const old = previous || (options.ignoreHistorical ? null : historical[hash]);
      for (const v of videos) {
        let clips = [];
        const prior =
          old?.clips?.filter(
            (c) =>
              path.basename(c.path).toLowerCase() === path.basename(v.file).toLowerCase() &&
              Math.abs(c.duration - v.durationSeconds) < 0.05,
          ) || [];
        const unique =
          videos.filter(
            (a) => path.basename(a.file).toLowerCase() === path.basename(v.file).toLowerCase(),
          ).length === 1;
        if (
          unique &&
          prior.length &&
          prior.every((c) => !c.identity || c.identity.sampleHash === v.identity.sampleHash)
        )
          clips = prior.map((c) => ({ ...c, path: v.file, reused: true }));
        if (!clips.length) clips = gpsMatch(ld, segments, v);
        if (!clips.length && goodRTK.length === 1)
          clips = djiMatch(v, goodRTK[0].data, goodRTK[0].segments);
        if (!clips.length && !options.skipPatterns) {
          const day = path.basename(filename).match(/^\d{8}/)?.[0],
            videoDay = v.file.match(/20\d{6}/)?.[0];
          if (!day || !videoDay || day === videoDay) clips = imuMatch(ld, v, duration);
        }
        record.clips.push(...clips.map((c) => ({ ...c, identity: v.identity })));
      }
      if (previous) {
        for (const clip of previous.clips)
          if (!record.clips.some((c) => c.path === clip.path)) record.clips.push(clip);
        record.rtkSync ||= previous.rtkSync;
      }
      record.clips.sort((a, b) => a.ldStart - b.ldStart);
      // Independently validated chapters are retained; a filename alone never extends a match.
      record.status = record.clips.length
        ? "matched"
        : videos.length
          ? "review-needed"
          : "no-video";
      if (previous) {
        await atomicJSON(dest + ".backup", portable(previous, path.dirname(dest)));
      }
      await atomicJSON(dest, portable(record, path.dirname(dest)));
      report.records.push({
        path: filename,
        hash,
        syncPath: dest,
        status: record.status,
        clips: record.clips.length,
        rtk: !!record.rtkSync,
      });
      progress({ message: path.basename(filename) + " · " + record.status });
    } catch (e) {
      report.records.push({ path: filename, status: "error", reason: e.message });
    }
  }
  await atomicJSON(path.join(cacheDir, "report.json"), report);
  progress({ message: "완료", done: true });
  return report;
}
module.exports = {
  run,
  scan,
  atomicJSON,
  expandRecord,
  portable,
  correlation,
  fitSignal,
  utcGPS,
  clockSegments,
  gpsMatch,
  validateRTK,
  quaternionSignal,
  fingerprint,
  djiMatch,
  imuMatch,
};
