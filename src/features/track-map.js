import { YONGIN_MAP } from "./bundled-map.js";
import { SECTION_PROFILE } from "./sections-config.js";
const satellite = {
  key: "",
  tiles: new Map(),
  epoch: 0,
  failed: false,
  credit: "Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  redraw: () => {},
  message: () => {},
};
const bundledImage = new Image();
const bundledCanvases = new Map();
bundledImage.onload = () => {
  for (const [canvas, redraw] of bundledCanvases) {
    if (canvas.isConnected) redraw();
    else bundledCanvases.delete(canvas);
  }
};
bundledImage.src = YONGIN_MAP.imageURL;
const circumference = 2 * Math.PI * 6378137;
const bundledBounds = {
  left: 0.5 + YONGIN_MAP.boundsMeters.west / circumference,
  right: 0.5 + YONGIN_MAP.boundsMeters.east / circumference,
  top: 0.5 - YONGIN_MAP.boundsMeters.north / circumference,
  bottom: 0.5 - YONGIN_MAP.boundsMeters.south / circumference,
};
const imageryBase =
  "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer";
export function configureSatellite(key, redraw, message) {
  satellite.epoch++;
  satellite.key = key;
  satellite.tiles.clear();
  satellite.failed = false;
  satellite.redraw = redraw;
  satellite.message = message;
  if (!key) return;
  const epoch = satellite.epoch;
  message("위성지도 연결 중 · 인증 실패 시 오프라인 경로로 표시합니다.");
  fetch(imageryBase + "?f=json&token=" + encodeURIComponent(key), {
    cache: "no-store",
    referrerPolicy: "no-referrer",
  })
    .then((r) => r.json())
    .then((info) => {
      if (epoch !== satellite.epoch) return;
      if (info.error) throw new Error("인증/권한 오류");
      if (info.copyrightText) satellite.credit = info.copyrightText;
      redraw();
    })
    .catch(() => {
      if (epoch === satellite.epoch) {
        satellite.failed = true;
        message(
          "위성지도 연결 실패 · 키·지도 권한·인터넷 연결을 확인하세요. GPS 경로는 계속 표시됩니다.",
        );
        redraw();
      }
    });
}
function mercator(lon, lat) {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [
    (lon + 180) / 360,
    0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  ];
}
function imageryTile(z, x, y) {
  const id = `${z}/${y}/${x}`;
  if (!satellite.tiles.has(id) && !satellite.failed) {
    const img = new Image(),
      epoch = satellite.epoch;
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    const record = { img, ready: false };
    satellite.tiles.set(id, record);
    img.onload = () => {
      if (epoch === satellite.epoch) {
        record.ready = true;
        satellite.redraw();
      }
    };
    img.onerror = () => {
      if (epoch === satellite.epoch) {
        satellite.failed = true;
        satellite.message(
          "위성영상 요청 실패 · API 키와 지도 권한을 확인하세요. 오프라인 경로로 전환했습니다.",
        );
        satellite.redraw();
      }
    };
    img.src =
      imageryBase +
      "/tile/" +
      id +
      "?token=" +
      encodeURIComponent(satellite.key);
    if (satellite.tiles.size > 180)
      satellite.tiles.delete(satellite.tiles.keys().next().value);
  }
  return satellite.tiles.get(id);
}
export function drawTrackMap(canvas, tracks, selected = -1, options = {}) {
  if (!Array.isArray(tracks))
    tracks = tracks ? [{ ...tracks, color: "#6ff1c0" }] : [];
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = window.devicePixelRatio || 1;
  if (!w || !h) return;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.fillStyle = "#101a28";
  ctx.fillRect(0, 0, w, h);
  ctx.font = "10px Segoe UI";
  ctx.fillStyle = "#b6c8dd";
  bundledCanvases.set(canvas, () =>
    drawTrackMap(canvas, tracks, selected, options),
  );
  const points = tracks.flatMap((t) => t.points || []);
  let xmin = Infinity,
    xmax = -Infinity,
    ymin = Infinity,
    ymax = -Infinity;
  for (const p of points) {
    const [x, y] = mercator(p.lon, p.lat);
    xmin = Math.min(xmin, x);
    xmax = Math.max(xmax, x);
    ymin = Math.min(ymin, y);
    ymax = Math.max(ymax, y);
  }
  if (!points.length) {
    xmin = bundledBounds.left;
    xmax = bundledBounds.right;
    ymin = bundledBounds.top;
    ymax = bundledBounds.bottom;
  }
  for (const gate of SECTION_PROFILE.gates)
    for (const point of gate) {
      const [x, y] = mercator(...point);
      xmin = Math.min(xmin, x);
      xmax = Math.max(xmax, x);
      ymin = Math.min(ymin, y);
      ymax = Math.max(ymax, y);
    }
  // Fit the full saved image as well as the GPS route at the default zoom.
  if (options.background !== false) {
    xmin = Math.min(xmin, bundledBounds.left);
    xmax = Math.max(xmax, bundledBounds.right);
    ymin = Math.min(ymin, bundledBounds.top);
    ymax = Math.max(ymax, bundledBounds.bottom);
  }
  const mapMidY = (22 + h - 30) / 2;
  const signature = tracks.map((t) => `${t.session?.id}:${t.lapId}`).join(",");
  if (canvas.mapSignature !== signature) {
    canvas.mapSignature = signature;
    canvas.mapZoom = 1;
    canvas.mapCenter = null;
  }
  const baseScale = Math.min(
      (w - 44) / Math.max(1e-9, xmax - xmin),
      Math.max(1, h - 52) / Math.max(1e-9, ymax - ymin),
    ),
    scale = baseScale * (canvas.mapZoom || 1),
    center = canvas.mapCenter || [(xmin + xmax) / 2, (ymin + ymax) / 2];
  const xy = (lon, lat) => {
    const p = mercator(lon, lat);
    return [
      w / 2 + (p[0] - center[0]) * scale,
      mapMidY + (p[1] - center[1]) * scale,
    ];
  };
  const localVisible =
    options.background !== false &&
    (options.localOnly || !satellite.key || satellite.failed) &&
    bundledImage.complete &&
    bundledImage.naturalWidth > 0;
  canvas.dataset.mapSource =
    options.background === false
      ? "route"
      : localVisible
        ? "yongin"
        : options.background !== false &&
            !options.localOnly &&
            satellite.key &&
            !satellite.failed
          ? "online"
          : "loading";
  if (localVisible) {
    const b = bundledBounds;
    ctx.drawImage(
      bundledImage,
      w / 2 + (b.left - center[0]) * scale,
      mapMidY + (b.top - center[1]) * scale,
      (b.right - b.left) * scale,
      (b.bottom - b.top) * scale,
    );
  }
  if (
    options.background !== false &&
    !options.localOnly &&
    satellite.key &&
    !satellite.failed
  ) {
    const z = Math.max(
        0,
        Math.min(19, Math.ceil(Math.log2((scale * dpr) / 256))),
      ),
      n = 2 ** z,
      size = scale / n;
    const x0 = Math.max(0, Math.floor((center[0] - w / 2 / scale) * n)),
      x1 = Math.min(n - 1, Math.floor((center[0] + w / 2 / scale) * n)),
      y0 = Math.max(0, Math.floor((center[1] - mapMidY / scale) * n)),
      y1 = Math.min(n - 1, Math.floor((center[1] + mapMidY / scale) * n));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const tile = imageryTile(z, x, y);
        if (tile?.ready)
          ctx.drawImage(
            tile.img,
            w / 2 + (x / n - center[0]) * scale,
            mapMidY + (y / n - center[1]) * scale,
            size + 0.5,
            size + 0.5,
          );
      }
  }
  for (const track of tracks) {
    const pts = track.points || [],
      sections = (track.sections || []).filter((section) =>
        options.selectedIds
          ? options.selectedIds.includes(section.id)
          : section.id >= selected &&
            section.id <= (options.sectionEnd ?? selected),
      );
    const channel = track.session?.data.channels.find(
      (c) =>
        !c.error &&
        (options.color === "speed"
          ? /^Ground Speed$/i.test(c.name)
          : options.color === "brake"
            ? /Brake Pres Front|Brake Pedal Pos/i.test(c.name)
            : false),
    );
    const value = (p) =>
      channel?.value(Math.min(channel.count - 1, Math.round(p.t * channel.hz)));
    let min = Infinity,
      max = -Infinity;
    if (channel)
      for (const p of pts) {
        const v = value(p);
        if (Number.isFinite(v)) {
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i];
      if (b.t - a.t > 0.5) continue;
      const active =
        selected < 0 ||
        sections.some(
          (section) =>
            section.matched && a.t >= section.start && b.t <= section.end,
        );
      ctx.strokeStyle = active
        ? channel && Number.isFinite(value(b))
          ? `hsl(${220 - (220 * (value(b) - min)) / (max - min || 1)} 90% 60%)`
          : track.color
        : track.color;
      ctx.globalAlpha = active ? 1 : 0.35;
      ctx.lineWidth = active ? 4.5 : 1.5;
      ctx.lineCap = "butt";
      ctx.setLineDash(track.dashed ? [8, 6] : []);
      ctx.beginPath();
      ctx.moveTo(...xy(a.lon, a.lat));
      ctx.lineTo(...xy(b.lon, b.lat));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    if (selected >= 0) {
      const valid = sections.filter((s) => s.matched);
      if (valid.length) {
        const times = [
          Math.min(...valid.map((s) => s.start)),
          Math.max(...valid.map((s) => s.end)),
        ];
        for (const time of times) {
          const p = pts.find((p) => Math.abs(p.t - time) < 1e-8);
          if (!p) continue;
          ctx.beginPath();
          ctx.arc(...xy(p.lon, p.lat), 4, 0, Math.PI * 2);
          ctx.fillStyle = track.color;
          ctx.fill();
          ctx.strokeStyle = "white";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }
    if (options.playback && pts.length) {
      let a = 0,
        b = pts.length - 1;
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (pts[m].t < track.time) a = m;
        else b = m;
      }
      const p =
        Math.abs(pts[a].t - track.time) < Math.abs(pts[b].t - track.time)
          ? pts[a]
          : pts[b];
      if (Math.abs(p.t - track.time) < 0.15) {
        ctx.beginPath();
        ctx.arc(...xy(p.lon, p.lat), 4, 0, Math.PI * 2);
        ctx.fillStyle = track.color;
        ctx.fill();
        ctx.strokeStyle = "white";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    if (channel && Number.isFinite(min)) {
      ctx.fillStyle = "#fff";
      ctx.fillText(
        `${options.color === "speed" ? "속도" : "브레이크 원본"}: 파랑 ${min.toFixed(1)} → 빨강 ${max.toFixed(1)} ${channel.unit} (랩별)`,
        6,
        h - 20,
      );
    }
  }
  if (options.background !== false) {
    let legendX = 8;
    ctx.font = "10px Segoe UI";
    for (const track of tracks) {
      const label = track.label || "",
        width = ctx.measureText(label).width + 29;
      if (legendX + width > w - 8) break;
      ctx.fillStyle = "#101a28df";
      ctx.fillRect(legendX - 3, 1, width, 17);
      ctx.strokeStyle = track.color;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(legendX, 9);
      ctx.lineTo(legendX + 14, 9);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.fillText(label, legendX + 19, 13);
      legendX += width + 4;
    }
  }
  SECTION_PROFILE.gates.forEach((g, i) => {
    if (options.visibleGates && !options.visibleGates.includes(i)) return;
    const a = xy(...g[0]),
      b = xy(...g[1]);
    ctx.strokeStyle = "#ffffffcc";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
    ctx.strokeStyle = "#000000";
    const selectedGates = (options.selectedIds || []).flatMap((id) =>
      id === 16 ? [5, 13] : [id, id + 1],
    );
    ctx.lineWidth = selected >= 0 && selectedGates.includes(i) ? 5 : 3;
    ctx.stroke();
    if (i < 16) {
      ctx.font = "bold 11px Segoe UI";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText(String(i + 1), a[0] + 3, a[1] - 4);
      ctx.fillStyle = "#000000";
      ctx.fillText(String(i + 1), a[0] + 3, a[1] - 4);
    }
  });
  for (const gate of options.startGates || []) {
    const a = xy(...gate[0]),
      b = xy(...gate[1]);
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.strokeStyle = "white";
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = "#e26cff";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.font = "bold 11px Segoe UI";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("START", b[0] + 5, b[1] - 5);
  }
  ctx.fillStyle = "#101a28dd";
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillStyle = "#e9f0fa";
  ctx.fillText(
    options.background !== false &&
      !options.localOnly &&
      satellite.key &&
      !satellite.failed
      ? "Powered by Esri · ⓘ 출처"
      : options.background === false
        ? "N ↑ · GPS 경로 / 섹션"
        : "yongin · Powered by Esri · " + YONGIN_MAP.attribution,
    6,
    h - 5,
  );
  canvas.title =
    options.background !== false &&
    !options.localOnly &&
    satellite.key &&
    !satellite.failed
      ? "Powered by Esri — " + satellite.credit
      : options.background === false
        ? "GPS 경로 · 경로 클릭으로 시간 이동"
        : "yongin | Powered by Esri | " +
          YONGIN_MAP.attribution +
          " | 저장 지도 1305×598 · 휠 확대 / 더블클릭 전체";
  canvas.onclick = (e) => {
    if (performance.now() - (canvas.mapDragEndedAt || -Infinity) < 250) return;
    if (
      e.offsetY > h - 18 &&
      options.background !== false &&
      satellite.key &&
      !satellite.failed
    ) {
      satellite.message("지도 출처: " + satellite.credit);
      return;
    }
    let best = null,
      dist = Infinity;
    for (const track of tracks)
      for (const p of track.points || []) {
        const sections = (track.sections || []).filter((section) =>
          options.selectedIds
            ? options.selectedIds.includes(section.id)
            : section.id >= selected &&
              section.id <= (options.sectionEnd ?? selected),
        );
        if (
          selected >= 0 &&
          !sections.some(
            (section) =>
              section.matched && p.t >= section.start && p.t <= section.end,
          )
        )
          continue;
        const q = xy(p.lon, p.lat),
          d = Math.hypot(q[0] - e.offsetX, q[1] - e.offsetY);
        if (d < dist) {
          best = { track, p };
          dist = d;
        }
      }
    if (best && dist < 25) options.onPick?.(best.track, best.p);
  };
  canvas.style.touchAction = "none";
  canvas.style.cursor = canvas.mapPan ? "grabbing" : "grab";
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    canvas.mapPan = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      center: [...center],
      scale,
      moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    const pan = canvas.mapPan;
    if (!pan || e.pointerId !== pan.id) return;
    const dx = e.clientX - pan.x,
      dy = e.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    pan.moved = true;
    canvas.mapCenter = [
      pan.center[0] - dx / pan.scale,
      pan.center[1] - dy / pan.scale,
    ];
    drawTrackMap(canvas, tracks, selected, options);
  };
  const endPan = (e) => {
    const pan = canvas.mapPan;
    if (!pan || e.pointerId !== pan.id) return;
    if (pan.moved) canvas.mapDragEndedAt = performance.now();
    canvas.mapPan = null;
    canvas.style.cursor = "grab";
    if (canvas.hasPointerCapture(e.pointerId))
      canvas.releasePointerCapture(e.pointerId);
  };
  canvas.onpointerup = endPan;
  canvas.onpointercancel = endPan;
  canvas.onlostpointercapture = endPan;
  canvas.onwheel = (e) => {
    e.preventDefault();
    const old = canvas.mapZoom || 1,
      next = Math.max(1, Math.min(32, old * (e.deltaY < 0 ? 1.3 : 1 / 1.3))),
      worldAt = [
        center[0] + (e.offsetX - w / 2) / scale,
        center[1] + (e.offsetY - mapMidY) / scale,
      ];
    canvas.mapZoom = next;
    canvas.mapCenter =
      next === 1
        ? null
        : [
            worldAt[0] - (e.offsetX - w / 2) / (baseScale * next),
            worldAt[1] - (e.offsetY - mapMidY) / (baseScale * next),
          ];
    drawTrackMap(canvas, tracks, selected, options);
  };
  canvas.ondblclick = () => {
    canvas.mapZoom = 1;
    canvas.mapCenter = null;
    drawTrackMap(canvas, tracks, selected, options);
  };
}
