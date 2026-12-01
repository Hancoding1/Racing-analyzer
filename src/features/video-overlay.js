import { tyreColor } from "./tyre-view.js";
import { TRACK_PROFILES } from "./track-profiles.js";
export const VIDEO_WIDGETS = {
  tyres: "타이어 온도 색상",
  gg: "GG 다이어그램",
  engine: "엔진 온도",
  rpm: "엔진 RPM",
  gear: "기어",
  throttle: "스로틀",
  map: "전체 코스 위치",
  steering: "스티어링 휠",
};
export function videoGGTrail(channels, time, start, sample, seconds = 2) {
  const duration = Number.isFinite(seconds)
    ? Math.max(0, Math.min(30, seconds))
    : 2;
  const x = channels.find((c) => /^G Force Lat$/i.test(c.name));
  const y = channels.find((c) => /^G Force Long$/i.test(c.name));
  if (!x || !y || !/^g$/i.test(x.unit) || !/^g$/i.test(y.unit)) return [];
  const hz = Math.min(x.hz, y.hz, 100),
    result = [];
  for (
    let i = Math.ceil(Math.max(start, time - duration) * hz);
    i <= Math.floor(time * hz);
    i++
  ) {
    const t = i / hz,
      a = sample(x, t)?.value,
      b = sample(y, t)?.value;
    result.push({ t, x: a, y: b });
  }
  if (!result.length && duration === 0 && time >= start)
    result.push({
      t: time,
      x: sample(x, time)?.value,
      y: sample(y, time)?.value,
    });
  return result;
}
export function videoMapPoint(frame, sample) {
  if (!frame?.valid) return null;
  const rtk = frame.channels.rtkPoints;
  if (rtk?.length) {
    let a=0,b=rtk.length-1;
    while(b-a>1) {const m=(a+b)>>1; rtk[m].t<=frame.time ? a=m : b=m;}
    const q=Math.abs(rtk[a].t-frame.time)<Math.abs(rtk[b].t-frame.time)?rtk[a]:rtk[b];
    if(Math.abs(q.t-frame.time)<.3 && Number.isFinite(q.lon) && Number.isFinite(q.lat))
      return {x:q.lon,y:q.lat,source:'RTK'};
  }
  const value = name => sample(frame.channels.find(c=>!c.error && name.test(c.name)),frame.time)?.value;
  const lat=value(/^GPS Latitude$/i),lon=value(/^GPS Longitude$/i);
  return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)>1&&Math.abs(lon)>1
    ? {x:lon,y:lat,source:'GPS'} : null;
}
export function createVideoOverlay(api) {
  const root = api.host,
    stage = root.parentElement;
  const defaults = {
    tyres: [2, 3],
    gg: [72, 3],
    engine: [2, 50],
    rpm: [2, 66],
    gear: [45, 72],
    throttle: [67, 76],
    map: [45, 3],
    steering: [23, 67],
  };
  let config = {
    enabled: Object.keys(VIDEO_WIDGETS),
    positions: {},
    scales: {},
    ggSeconds: 2,
    rpmMax: 8000,
    channels: null,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(api.storageKey || "ld-video-overlay-v1"));
    if (saved) {
      config = { ...config, ...saved };
      if (!saved.scales)
        config.enabled = [...new Set([...config.enabled, "steering"])];
    }
  } catch {}
  if (!config.rpmGaugeV1) {
    config.enabled = [...new Set([...config.enabled, "rpm"])];
    const oldKey = ["channel:Engine RPM", "channel:RPM"].find(
      (k) => config.positions[k],
    );
    if (oldKey) config.positions.rpm = [...config.positions[oldKey]];
    config.rpmGaugeV1 = true;
  }
  let frame = null,
    menu = null,
    mapCache = null;
  const nodes = new Map();
  const save = () => {
    try {
      localStorage.setItem(api.storageKey || "ld-video-overlay-v1", JSON.stringify(config));
    } catch {}
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  save();
  function place(node, key) {
    const p = config.positions[key] ||
      defaults[key] || [
        2 +
          30 *
            ([...nodes.keys()]
              .filter((k) => k.startsWith("channel:"))
              .indexOf(key) %
              3),
        43,
      ];
    node.style.transformOrigin = "top left";
    node.style.transform = `scale(${config.scales?.[key] || 1})`;
    const r = root.getBoundingClientRect();
    node.style.left =
      clamp(
        (p[0] * r.width) / 100,
        0,
        Math.max(0, r.width - node.offsetWidth * (config.scales?.[key] || 1)),
      ) + "px";
    node.style.top =
      clamp(
        (p[1] * r.height) / 100,
        0,
        Math.max(0, r.height - node.offsetHeight * (config.scales?.[key] || 1)),
      ) + "px";
  }
  function make(key, title) {
    if (nodes.has(key)) return nodes.get(key);
    const node = document.createElement("section");
    node.className = "video-widget";
    node.dataset.widget = key;
    const heading = document.createElement("header");
    heading.textContent = title;
    heading.title = "드래그하여 이동 · 우클릭으로 표시 항목 선택";
    const body = document.createElement("div");
    body.className = "video-widget-body";
    node.append(heading, body);
    root.append(node);
    node.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      const b = node.getBoundingClientRect(),
        r = root.getBoundingClientRect(),
        dx = e.clientX - b.left,
        dy = e.clientY - b.top;
      const move = (ev) => {
        const x = clamp(
            ev.clientX - r.left - dx,
            0,
            Math.max(
              0,
              r.width - node.offsetWidth * (config.scales?.[key] || 1),
            ),
          ),
          y = clamp(
            ev.clientY - r.top - dy,
            0,
            Math.max(
              0,
              r.height - node.offsetHeight * (config.scales?.[key] || 1),
            ),
          );
        node.style.left = x + "px";
        node.style.top = y + "px";
        config.positions[key] = [
          (100 * x) / Math.max(1, r.width),
          (100 * y) / Math.max(1, r.height),
        ];
      };
      const up = () => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", up);
        node.removeEventListener("pointercancel", up);
        save();
      };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", up);
      node.addEventListener("pointercancel", up);
    });
    const value = { node, body };
    nodes.set(key, value);
    place(node, key);
    return value;
  }
  const current = (c) =>
    frame?.valid ? api.sample(c, frame.time)?.value : NaN;
  const find = (pattern) =>
    frame.channels.find((c) => !c.error && pattern.test(c.name));
  const temperatureRange = () => {
    const range = api.temperatureRange?.();
    return range && Number.isFinite(range.low) && Number.isFinite(range.high) && range.high > range.low
      ? range : {low:20, high:120};
  };
  const color = (v) => { const {low,high} = temperatureRange(); return tyreColor(v,low,high); };
  document.addEventListener("change", e => {
    if (["tyreLow", "tyreHigh"].includes(e.target.id) && frame) render(frame);
  });
  function canvas(body, w = 168, h = 140) {
    let c = body.querySelector("canvas");
    if (!c) {
      c = document.createElement("canvas");
      c.width = w * 2;
      c.height = h * 2;
      c.style.width = w + "px";
      c.style.height = h + "px";
      body.replaceChildren(c);
    }
    const g = c.getContext("2d");
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  }
  function gauge(body, value, min, max, unit, kind) {
    body.classList.toggle("video-vertical", kind === "throttle");
    if (!body.querySelector(".video-fill"))
      body.innerHTML =
        '<strong></strong><div class="video-meter"><div class="video-fill"></div></div><small></small>';
    body.querySelector("strong").textContent = Number.isFinite(value)
      ? value.toFixed(kind === "throttle" || kind === "rpm" ? 0 : 1) +
        " " +
        unit
      : "—";
    const fill = body.querySelector(".video-fill");
    const percent = Number.isFinite(value)
      ? 100 * clamp((value - min) / (max - min), 0, 1)
      : 0;
    fill.style.width = kind === "throttle" ? "100%" : percent + "%";
    fill.style.height = kind === "throttle" ? percent + "%" : "100%";
    fill.style.background = kind === "throttle" ? "#42e6a4" : "#f4b65f";
    body.querySelector("small").textContent =
      `${min}–${max} ${unit} · 표시 범위`;
  }
  function drawMap(body) {
    const g = canvas(body),
      profile =
        TRACK_PROFILES[frame.course === "short" ? "short" : "long"].centerline;
    if (!mapCache || mapCache.profile !== profile) {
      const points = [];
      for (
        let i = 0;
        i < profile.lat.length;
        i += Math.max(1, Math.floor(profile.lat.length / 600))
      )
        points.push({ x: profile.lon[i], y: profile.lat[i] });
      mapCache = { profile, points };
    }
    const p = mapCache.points,
      cos = Math.cos((p[0].y * Math.PI) / 180),
      xs = p.map((q) => q.x * cos),
      ys = p.map((q) => q.y),
      minX = Math.min(...xs),
      maxX = Math.max(...xs),
      minY = Math.min(...ys),
      maxY = Math.max(...ys),
      k = Math.min(148 / (maxX - minX), 112 / (maxY - minY));
    const xy = (q) => [
      84 + (q.x * cos - (maxX + minX) / 2) * k,
      66 - (q.y - (maxY + minY) / 2) * k,
    ];
    g.strokeStyle = "#e1edf5";
    g.lineWidth = 2;
    g.beginPath();
    p.forEach((q, i) => {
      const [a, b] = xy(q);
      i ? g.lineTo(a, b) : g.moveTo(a, b);
    });
    g.closePath();
    g.stroke();
    const frames = [frame, ...(frame.mapPeers || [])].sort((a,b)=>{
      const delta=Number.isFinite(a.courseDistance)&&Number.isFinite(b.courseDistance)?a.courseDistance-b.courseDistance:0;
      return Math.abs(delta)>1e-6?delta:(a.markerRole||'A').localeCompare(b.markerRole||'A');
    });
    const markers = frames.map(f=>({...f, point:videoMapPoint(f,api.sample)}));
    body.dataset.mapMarkers = JSON.stringify(markers.map(f=>({role:f.markerRole||'A',color:f.color,point:f.point,time:f.time,distance:f.courseDistance})));
    for (const marker of markers) {
      if (!marker.point) continue;
      const [a,b]=xy(marker.point);
      if(a<0||a>168||b<0||b>140) continue;
      g.beginPath();g.arc(a,b,5,0,Math.PI*2);
      g.fillStyle=marker.color||'#ff7043';g.fill();
      g.strokeStyle='#141b24';g.lineWidth=1;g.stroke();
    }
    g.font='10px sans-serif';
    for (const [i, marker] of [...markers].sort((a,b)=>(a.markerRole||'A').localeCompare(b.markerRole||'A')).entries()) {
      g.fillStyle=marker.color||'#e1edf5';
      g.fillText(`${marker.markerRole==='B'?'● B 비교':'● A 현재'} · ${marker.point?.source||'위치 없음'}`,5,124+i*12);
    }
  }

  function render(next) {
    frame = next;
    const visible = new Set(config.enabled.filter((k) => VIDEO_WIDGETS[k]));
    for (const key of visible) {
      const { body } = make(key, VIDEO_WIDGETS[key]);
      if (key === "tyres") {
        if (!body.children.length)
          body.innerHTML =
            '<div class="video-tyres">' +
            ["FL", "FR", "RL", "RR"]
              .map(
                (w) => `<div><span>${w}</span><i data-wheel="${w}"></i></div>`,
              )
              .join("") +
            "</div><small>20 → 130 °C · 파랑 → 빨강</small>";
        for (const wheel of ["FL", "FR", "RL", "RR"]) {
          const cs = next.channels.filter(
              (c) =>
                new RegExp("^" + wheel + "\\s+Temp\\s*\\d+$", "i").test(
                  c.name.trim(),
                ) && /^(C|°C|degC)$/i.test(c.unit),
            ),
            values = cs.map(current).filter(Number.isFinite),
            v = values.length
              ? values.reduce((a, b) => a + b, 0) / values.length
              : NaN;
          body.querySelector(`[data-wheel="${wheel}"]`).style.background =
            color(v);
        }
        const range = temperatureRange();
        body.querySelector("small").textContent = `${range.low} → ${range.high} °C · 타이어 온도창과 동일`;
        body.title =
          "각 타이어 숫자형 온도 채널의 현재 유효 샘플 평균. 회색은 데이터 없음. Inside 채널 제외.";
      } else if (key === "gg") {
        const g = canvas(body),
          trail = next.valid
            ? videoGGTrail(
                next.channels,
                next.time,
                next.scope?.start || 0,
                api.sample,
                config.ggSeconds,
              )
            : [];
        const range = 2;
        const title = nodes.get("gg").node.querySelector("header");
        title.textContent = `GG · 최근 ${config.ggSeconds}초`;
        g.strokeStyle = "#c5d7e2";
        g.lineWidth = 0.65;
        for (const radius of [0.5, 1, 1.5, 2]) {
          g.beginPath();
          g.arc(84, 70, (radius / range) * 55, 0, Math.PI * 2);
          g.stroke();
          g.fillStyle = "#e2edf5";
          g.font = "8px sans-serif";
          g.fillText(radius.toFixed(1), 86, 70 - (radius / range) * 55 + 9);
        }
        g.strokeStyle = "#698091";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(10, 70);
        g.lineTo(158, 70);
        g.moveTo(84, 8);
        g.lineTo(84, 130);
        g.stroke();
        g.fillStyle = "#b8c8da";
        g.fillText("횡 G", 130, 66);
        g.fillText("종 G", 88, 15);
        g.fillText(`±${range.toFixed(1)} G`, 5, 138);
        for (let i = 1; i < trail.length; i++) {
          const a = trail[i - 1],
            b = trail[i];
          if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) continue;
          g.strokeStyle = `rgba(76,230,184,${0.12 + (0.88 * i) / trail.length})`;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(84 + (a.x / range) * 55, 70 - (a.y / range) * 55);
          g.lineTo(84 + (b.x / range) * 55, 70 - (b.y / range) * 55);
          g.stroke();
        }
        const q = trail.at(-1);
        if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) {
          g.fillStyle = "#fff";
          g.beginPath();
          g.arc(
            84 + (q.x / range) * 55,
            70 - (q.y / range) * 55,
            4,
            0,
            Math.PI * 2,
          );
          g.fill();
        }
      } else if (key === "steering") {
        if (!body.querySelector("svg"))
          body.innerHTML =
            '<svg viewBox="0 0 100 100" width="90" height="90" aria-label="스티어링 휠"><circle cx="50" cy="50" r="42" fill="none" stroke="white" stroke-width="9"/><path d="M12 43 L50 50 L88 43 M50 50 L50 91" fill="none" stroke="white" stroke-width="8"/><circle cx="50" cy="50" r="12" fill="#344253" stroke="white" stroke-width="3"/><path d="M50 5 L50 16" stroke="#58f6cb" stroke-width="5"/></svg><small></small>';
        const c = find(/^(Steering Wheel Angle|Steering Angle)$/i),
          v = c && /deg|°/i.test(c.unit) ? current(c) : NaN;
        body.querySelector("svg").style.transform =
          "rotate(" + (Number.isFinite(v) ? v : 0) + "deg)";
        body.querySelector("svg").style.opacity = Number.isFinite(v) ? 1 : 0.35;
        body.querySelector("small").textContent = Number.isFinite(v)
          ? v.toFixed(1) + "°"
          : "—";
      } else if (key === "engine") {
        const c = find(
          /^(Engine Temp|Coolant Temp|Engine Coolant Temp|Water Temp)$/i,
        );
        const value = c && /^(C|°C|degC)$/i.test(c.unit) ? current(c) : NaN;
        body.textContent = Number.isFinite(value)
          ? value.toFixed(1) + " °C"
          : "—";
      } else if (key === "rpm") {
        const c = find(/^(Engine RPM|RPM)$/i);
        gauge(
          body,
          c && /^rpm$/i.test(c.unit) ? current(c) : NaN,
          0,
          Number.isFinite(config.rpmMax) && config.rpmMax > 0
            ? config.rpmMax
            : 8000,
          "rpm",
          "rpm",
        );
      } else if (key === "throttle") {
        const c = find(/^(Throttle Pos|Throttle Position|Accel Pedal Pos)$/i);
        gauge(
          body,
          c && /%/.test(c.unit) ? current(c) : NaN,
          0,
          100,
          "%",
          "throttle",
        );
      } else if (key === "gear") {
        const v = current(find(/^(Gear|Gear Position)$/i));
        body.textContent = Number.isFinite(v)
          ? v === 0
            ? "N"
            : Math.round(v).toString()
          : "—";
        body.classList.add("video-gear");
      } else if (key === "map") drawMap(body);
    }
    const reserved =
      /^(Engine RPM|RPM|Engine Temp|Coolant Temp|Engine Coolant Temp|Water Temp|Steering Wheel Angle|Steering Angle|Throttle Pos|Throttle Position|Accel Pedal Pos|Gear|Gear Position)$/i;
    for (const name of api.chosen()) {
      if (reserved.test(name)) continue;
      const c = next.channels.find((c) => c.name === name);
      if (!c) continue;
      const key = "channel:" + name;
      visible.add(key);
      const { body } = make(key, `${name} · ${c.hz} Hz`),
        v = current(c);
      body.textContent = Number.isFinite(v)
        ? v.toFixed(/rpm/i.test(name) ? 0 : 1) + " " + c.unit
        : "—";
    }
    for (const [key, { node }] of nodes) {
      node.hidden = !visible.has(key);
      if (!node.hidden && !node.hasPointerCapture?.(1)) place(node, key);
    }
  }
  function closeMenu() {
    menu?.remove();
    menu = null;
  }
  stage.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeMenu();
    menu = document.createElement("div");
    menu.className = "video-overlay-menu";
    menu.setAttribute("role", "menu");
    const heading = document.createElement("strong");
    heading.textContent = "영상 표시 항목";
    menu.append(heading);
    const sizeLabel = document.createElement("label"),
      sizeSelect = document.createElement("select"),
      slider = document.createElement("input"),
      output = document.createElement("output");
    for (const [key, title] of [
      ["all", "전체 크기"],
      ...Object.entries(VIDEO_WIDGETS),
      ...api.chosen().map((n) => ["channel:" + n, n]),
    ]) {
      const o = document.createElement("option");
      o.value = key;
      o.textContent = title;
      sizeSelect.append(o);
    }
    sizeSelect.value =
      e.target.closest(".video-widget")?.dataset.widget || "all";
    slider.type = "range";
    slider.min = 50;
    slider.max = 200;
    slider.step = 5;
    slider.setAttribute("aria-label", "표시 크기");
    const refreshSize = () => {
      slider.value = 100 * (config.scales?.[sizeSelect.value] || 1);
      output.textContent = slider.value + "%";
    };
    sizeSelect.onchange = refreshSize;
    refreshSize();
    slider.oninput = () => {
      config.scales ||= {};
      const keys =
        sizeSelect.value === "all"
          ? [
              ...Object.keys(VIDEO_WIDGETS),
              ...api.chosen().map((n) => "channel:" + n),
              "all",
            ]
          : [sizeSelect.value];
      for (const key of keys) config.scales[key] = Number(slider.value) / 100;
      output.textContent = slider.value + "%";
      save();
      if (frame) render(frame);
    };
    sizeLabel.append(sizeSelect, slider, output);
    menu.append(sizeLabel);
    const tailLabel = document.createElement("label"),
      tailInput = document.createElement("input");
    tailLabel.textContent = "GG 꼬리 (초)";
    tailInput.type = "number";
    tailInput.min = "0";
    tailInput.max = "30";
    tailInput.step = ".5";
    tailInput.value = config.ggSeconds;
    tailInput.style.width = "70px";
    tailInput.setAttribute("aria-label", "GG 꼬리 시간");
    tailInput.onchange = () => {
      const value = Number(tailInput.value);
      config.ggSeconds = Number.isFinite(value) ? clamp(value, 0, 30) : 2;
      tailInput.value = config.ggSeconds;
      save();
      if (frame) render(frame);
    };
    tailLabel.append(tailInput);
    menu.append(tailLabel);
    const rpmLabel = document.createElement("label"),
      rpmInput = document.createElement("input");
    rpmLabel.textContent = "RPM 게이지 최대값";
    rpmInput.type = "number";
    rpmInput.min = "100";
    rpmInput.max = "100000";
    rpmInput.step = "100";
    rpmInput.value = config.rpmMax || 8000;
    rpmInput.style.width = "85px";
    rpmInput.setAttribute("aria-label", "RPM 게이지 최대값");
    rpmInput.onchange = () => {
      const value = Number(rpmInput.value);
      if (Number.isFinite(value) && value >= 100 && value <= 100000)
        config.rpmMax = Math.round(value);
      rpmInput.value = config.rpmMax || 8000;
      save();
      if (frame) render(frame);
    };
    rpmLabel.append(rpmInput, document.createTextNode(" rpm"));
    menu.append(rpmLabel);
    function option(title, checked, change) {
      const label = document.createElement("label"),
        box = document.createElement("input");
      box.type = "checkbox";
      box.checked = checked;
      box.onchange = () => {
        change(box.checked);
        save();
        if (frame) render(frame);
      };
      label.append(box, document.createTextNode(title));
      menu.append(label);
    }
    for (const [key, title] of Object.entries(VIDEO_WIDGETS))
      option(title, config.enabled.includes(key), (yes) => {
        config.enabled = yes
          ? [...new Set([...config.enabled, key])]
          : config.enabled.filter((k) => k !== key);
      });
    for (const c of frame?.channels || []) {
      if (
        c.error ||
        /^(Engine RPM|RPM|Engine Temp|Coolant Temp|Engine Coolant Temp|Water Temp|Steering Wheel Angle|Steering Angle|Throttle Pos|Throttle Position|Accel Pedal Pos|Gear|Gear Position)$/i.test(
          c.name,
        )
      )
        continue;
      option(
        c.name + " · " + c.hz + " Hz",
        api.chosen().includes(c.name),
        (yes) => {
          const a = yes
            ? [...new Set([...api.chosen(), c.name])]
            : api.chosen().filter((n) => n !== c.name);
          config.channels = a;
          api.onChosen(a);
        },
      );
    }
    const reset = document.createElement("button");
    reset.textContent = "위치 초기화";
    reset.onclick = () => {
      config.positions = {};
      save();
      if (frame) render(frame);
    };
    menu.append(reset);
    document.body.append(menu);
    menu.style.left =
      Math.max(0, Math.min(e.clientX, innerWidth - menu.offsetWidth - 8)) +
      "px";
    menu.style.top =
      Math.max(0, Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)) +
      "px";
  });
  document.addEventListener("pointerdown", (e) => {
    if (menu && !menu.contains(e.target)) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });
  new ResizeObserver(() => {
    for (const [key, { node }] of nodes) place(node, key);
  }).observe(root);
  return {
    render,
    openMenu: () => {
      const rect = stage.getBoundingClientRect();
      stage.dispatchEvent(new MouseEvent("contextmenu", {bubbles:true, cancelable:true, clientX:rect.right-280, clientY:rect.top+12}));
    },
    snapshot: () => structuredClone(config),
    restore: (value) => {
      if (value) {
        config = { ...config, ...value };
        save();
        if (config.channels) api.onChosen(config.channels);
        if (frame) render(frame);
      }
    },
    savedChannels: () => config.channels,
  };
}
