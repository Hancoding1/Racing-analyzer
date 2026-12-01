import { renderRunConditionsSummary } from "./run-summary.js";
import { tyreChannels, tyreSample } from "./tyre-view.js";
export function validBandRange(low, high) {
  return (
    Number.isFinite(low) &&
    Number.isFinite(high) &&
    low >= 0 &&
    high <= 100 &&
    low < high
  );
}
export function bandQuantiles(
  values,
  low = 25,
  high = 75,
  lightLow = 0,
  lightHigh = 100,
) {
  if (!validBandRange(low, high) || !validBandRange(lightLow, lightHigh))
    throw new RangeError("백분위는 0~100 사이에서 하한 < 상한이어야 합니다.");
  const a = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!a.length) return null;
  const q = (p) => {
    const x = (a.length - 1) * p,
      i = Math.floor(x);
    return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (x - i);
  };
  return {
    min: a[0],
    lightLow: q(lightLow / 100),
    lightHigh: q(lightHigh / 100),
    q1: q(low / 100),
    median: q(0.5),
    q3: q(high / 100),
    max: a.at(-1),
    n: a.length,
  };
}
export function seriesValue(points, x) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (
      ![a.x, b.x, a.y, b.y, a.t, b.t].every(Number.isFinite) ||
      x < a.x ||
      x > b.x ||
      b.x <= a.x ||
      b.t <= a.t ||
      b.t - a.t > 1.51 ||
      b.x - a.x > 10 + 100 * (b.t - a.t)
    )
      continue;
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return NaN;
}
export function createTyreDistribution(api) {
  const host = document.getElementById("tyreView"),
    left = document.createElement("div");
  left.className = "tyre-left";
  while (host.firstChild) left.append(host.firstChild);
  host.append(left);
  const root = document.createElement("section");
  root.className = "tyre-distribution";
  root.innerHTML =
    '<strong>섹션별 온도 분포</strong><div class="tyre-controls"><select class="files" aria-label="온도 분포 파일"></select><button class="all">이 파일 전체</button><button class="none">이 파일 해제</button><select class="axis" aria-label="온도 분포 X축"><option value="distance">코스 거리 [m]</option><option value="time">섹션 경과 시간 [s]</option></select><label>진한 띠 <input class="band-low" type="number" min="0" max="100" step="any" value="25" aria-label="분포 하한 백분위"> ~ <input class="band-high" type="number" min="0" max="100" step="any" value="75" aria-label="분포 상한 백분위"> %</label><label>옅은 띠 <input class="light-low" type="number" min="0" max="100" step="any" value="0" aria-label="옅은 띠 하한 백분위"> ~ <input class="light-high" type="number" min="0" max="100" step="any" value="100" aria-label="옅은 띠 상한 백분위"> %</label></div><div class="distribution-laps" aria-label="분포 전용 랩 선택"></div><p class="distribution-note"></p><div class="distribution-plots"></div>';
  host.append(root);
  const comparison = document.createElement("section");
  comparison.className = "tyre-comparison-setups";
  comparison.setAttribute("aria-label", "분포 비교 파일 셋업");
  const setupPair = document.createElement("div");
  setupPair.className = "tyre-setup-pair";
  const currentSummary = host.querySelector("#tyreRunSummary");
  if (currentSummary) setupPair.append(currentSummary);
  setupPair.append(comparison);
  host.prepend(setupPair);
  const select = root.querySelector(".files"),
    lapList = root.querySelector(".distribution-laps"),
    axis = root.querySelector(".axis"),
    note = root.querySelector("p"),
    plots = root.querySelector(".distribution-plots");
  const lowInput = root.querySelector(".band-low"),
    highInput = root.querySelector(".band-high"),
    lightLowInput = root.querySelector(".light-low"),
    lightHighInput = root.querySelector(".light-high");
  let bandLow = 25,
    bandHigh = 75,
    lightBandLow = 0,
    lightBandHigh = 100;
  function restoreBand(s) {
    lightBandLow = validBandRange(s?.lightBandLow, s?.lightBandHigh)
      ? s.lightBandLow
      : 0;
    lightBandHigh = validBandRange(s?.lightBandLow, s?.lightBandHigh)
      ? s.lightBandHigh
      : 100;
    lightLowInput.value = lightBandLow;
    lightHighInput.value = lightBandHigh;
    lightLowInput.setCustomValidity("");
    lightHighInput.setCustomValidity("");
    bandLow = validBandRange(s?.bandLow, s?.bandHigh) ? s.bandLow : 25;
    bandHigh = validBandRange(s?.bandLow, s?.bandHigh) ? s.bandHigh : 75;
    lowInput.value = bandLow;
    highInput.value = bandHigh;
    lowInput.setCustomValidity("");
    highInput.setCustomValidity("");
  }
  function changeBand() {
    const low = lowInput.valueAsNumber,
      high = highInput.valueAsNumber;
    const message = validBandRange(low, high)
      ? ""
      : "0~100 사이에서 하한을 상한보다 작게 입력하세요.";
    lowInput.setCustomValidity(message);
    highInput.setCustomValidity(message);
    if (message) {
      this.reportValidity();
      return;
    }
    bandLow = low;
    bandHigh = high;
    stamp = "";
    refresh();
    api.changed?.();
  }
  lowInput.onchange = highInput.onchange = changeBand;
  lightLowInput.onchange = lightHighInput.onchange = function () {
    const low = lightLowInput.valueAsNumber,
      high = lightHighInput.valueAsNumber;
    const message = validBandRange(low, high)
      ? ""
      : "0~100 사이에서 하한을 상한보다 작게 입력하세요.";
    lightLowInput.setCustomValidity(message);
    lightHighInput.setCustomValidity(message);
    if (message) {
      this.reportValidity();
      return;
    }
    lightBandLow = low;
    lightBandHigh = high;
    stamp = "";
    refresh();
    api.changed?.();
  };
  let file = "",
    stamp = "",
    chosen = {},
    cursors = [],
    selected = new Set(),
    listStamp = "";
  const available = () =>
    api.sessions().flatMap((session) =>
      session.laps
        .filter((lap) => !lap.partialStart && !lap.partialEnd)
        .map((lap) => ({
          session,
          lap,
          lapId: lap.id,
          key: `${session.id}:${lap.id}`,
        })),
    );
  select.onchange = () => {
    file = select.value;
    restoreBand(
      api.sessions().find((s) => String(s.id) === file)?.analysisSettings
        ?.distribution,
    );
    listStamp = "";
    refresh();
  };
  axis.onchange = () => {
    stamp = "";
    refresh();
  };
  root.querySelector(".all").onclick = async () => {
    const session = api.sessions().find((s) => String(s.id) === file);
    if (session && api.ensure && !(await api.ensure(session))) return;
    for (const e of available().filter((e) => String(e.session.id) === file))
      selected.add(e.key);
    if (session) api.used?.(session);
    stamp = listStamp = "";
    refresh();
    api.changed?.();
  };
  root.querySelector(".none").onclick = () => {
    for (const e of available().filter((e) => String(e.session.id) === file))
      selected.delete(e.key);
    stamp = listStamp = "";
    refresh();
    api.changed?.();
  };
  function refresh(force = false) {
    if (host.hidden && !force) return;
    const sessions = api.sessions(),
      names = sessions.map((s) => String(s.id));
    if (
      [...select.options].map((o) => o.value + o.textContent).join("|") !==
      sessions.map((s) => String(s.id) + s.name).join("|")
    ) {
      select.replaceChildren();
      for (const session of sessions) {
        const o = document.createElement("option");
        o.value = String(session.id);
        o.textContent = session.name;
        select.append(o);
      }
      if (!names.includes(file)) file = names[0] || "";
      select.value = file;
      listStamp = "";
    }
    const all = available(),
      shown = all.filter((e) => String(e.session.id) === file),
      lk = JSON.stringify([
        shown.map((e) => [e.key, e.lap.number, e.lap.duration]),
        [...selected],
      ]);
    if (lk !== listStamp) {
      listStamp = lk;
      lapList.replaceChildren();
      for (const e of shown) {
        const label = document.createElement("label"),
          check = document.createElement("input");
        check.type = "checkbox";
        check.dataset.lapKey = e.key;
        check.checked = selected.has(e.key);
        check.setAttribute("aria-label", `분포 랩 ${e.lap.number ?? e.lapId}`);
        check.onchange = async () => {
          if (check.checked && api.ensure && !(await api.ensure(e.session))) {
            check.checked = false;
            return;
          }
          if (check.checked) selected.add(e.key);
          else selected.delete(e.key);
          if (check.checked) api.used?.(e.session);
          stamp = listStamp = "";
          refresh();
          api.changed?.();
        };
        label.append(
          check,
          document.createTextNode(
            `랩 ${e.lap.number ?? e.lapId} · ${e.lap.duration.toFixed(3)} s`,
          ),
        );
        lapList.append(label);
      }
    }
    const comparisonSession = sessions.find(s => String(s.id) === file);
    const comparisonLaps = shown.filter(e => selected.has(e.key)).map(e => e.lap.number ?? e.lapId);
    const setupKey = JSON.stringify([file, comparisonLaps, comparisonSession?.analysisSettings?.conditions, comparisonSession?.analysisSettings?.chassisOverride]);
    if (comparison.dataset.signature !== setupKey) {
      comparison.dataset.signature = setupKey;
      comparison.replaceChildren();
      const summary = document.createElement("section");
      summary.className = "run-summary";
      renderRunConditionsSummary(summary, comparisonSession, "선택한 비교 파일");
      if (comparisonSession) {
        const laps = document.createElement("p");
        laps.textContent = comparisonLaps.length ? "이 파일의 분포 선택 랩: " + comparisonLaps.join(", ") : "이 파일에서 분포용 랩을 선택하세요.";
        summary.append(laps);
      }
      comparison.append(summary);
    }
    const waiting = [
      ...new Set(
        all
          .filter((e) => selected.has(e.key) && e.session.resident === false)
          .map((e) => e.session),
      ),
    ];
    if (waiting.length) {
      note.textContent = waiting.some((s) => s.loadError)
        ? "분포 원본 파일을 다시 연결하세요."
        : "분포 원본 데이터를 불러오는 중…";
      plots.replaceChildren();
      if (!waiting.some((s) => s.loadError))
        Promise.all(waiting.map((s) => api.ensure(s))).then((ok) => {
          if (ok.every(Boolean)) {
            stamp = "";
            refresh();
            api.changed?.();
          }
        });
      return;
    }
    const overlays = api.overlays(),
      entries = all.filter((e) => selected.has(e.key)),
      key = JSON.stringify([
        entries.map((e) => [e.key, api.scope(e)]),
        overlays.map((e) => [e.key, api.scope(e), api.color(e)]),
        axis.value,
        chosen,
        bandLow,
        bandHigh,
        lightBandLow,
        lightBandHigh,
      ]);
    if (key === stamp) {
      syncCursor();
      return;
    }
    stamp = key;
    plots.replaceChildren();
    cursors = [];
    note.textContent = `분포 전용 ${entries.length}랩 선택 · 왼쪽 랩 체크와 독립 · 위에서 섹션 선택 · 실선: 중앙값 / 진한 띠: ${bandLow}~${bandHigh}% / 옅은 띠: ${lightBandLow}~${lightBandHigh}% · 색상 곡선: 왼쪽 선택 랩(분포 통계와 별개) · 랩 간 분포(2랩 이상). 원본 온도 샘플 사이 선형 보간이며 측정 해상도는 증가하지 않습니다.`;
    if (
      axis.value === "distance" &&
      new Set(entries.map((e) => api.course(e))).size > 1
    ) {
      note.textContent = "거리 비교는 같은 코스의 랩만 선택하세요.";
      return;
    }
    for (const wheel of ["FL", "FR", "RL", "RR"]) {
      const panel = document.createElement("section"),
        head = document.createElement("div");
      head.className = "band-head";
      const title = document.createElement("strong");
      title.textContent = wheel;
      const sensor = document.createElement("select");
      sensor.setAttribute("aria-label", wheel + " 분포 센서");
      sensor.dataset.tyreSensor = wheel;
      const numbers = [
        ...new Set(
          entries.flatMap((e) =>
            tyreChannels(e.session.data.channels, wheel).map((c) =>
              Number(c.name.match(/\d+$/)[0]),
            ),
          ),
        ),
      ].sort((a, b) => a - b);
      if (!numbers.includes(chosen[wheel]))
        chosen[wheel] = numbers.includes(8) ? 8 : numbers[0];
      for (const n of numbers) {
        const o = document.createElement("option");
        o.value = n;
        o.textContent = "Temp " + n;
        sensor.append(o);
      }
      sensor.value = chosen[wheel];
      sensor.onchange = () => {
        chosen[wheel] = Number(sensor.value);
        stamp = "";
        refresh();
      };
      head.append(title, sensor);
      panel.append(head);
      const makeSeries = (e) => {
        const scope = api.scope(e),
          c = tyreChannels(e.session.data.channels, wheel).find(
            (c) => Number(c.name.match(/\d+$/)[0]) === chosen[wheel],
          );
        if (scope.error || !c || !/^(c|°c|degc|celsius)$/i.test(c.unit.trim()))
          return [];
        const d = axis.value === "distance" ? api.distance(e, c) : null;
        if (axis.value === "distance" && !d) return [];
        const times = [scope.start];
        for (let i = Math.ceil(scope.start * c.hz); i / c.hz < scope.end; i++)
          if (i / c.hz > scope.start) times.push(i / c.hz);
        times.push(scope.end);
        return times.map((t) => {
          const q = t * c.hz,
            i = Math.floor(q),
            f = q - i;
          const y =
            i >= 0 && i < c.count
              ? f < 1e-9
                ? c.value(i)
                : i + 1 < c.count
                  ? c.value(i) * (1 - f) + c.value(i + 1) * f
                  : NaN
              : NaN;
          return { t, x: d ? d.value(t * d.hz) : t - scope.start, y };
        });
      };
      const series = entries.map(makeSeries);
      const overlaySeries = overlays.map((e) => ({
        e,
        points:
          axis.value !== "distance" ||
          entries.every((r) => api.course(r) === api.course(e))
            ? makeSeries(e)
            : [],
      }));
      const valid = series
        .flat()
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      if (!valid.length) {
        const msg = document.createElement("p");
        msg.textContent = "유효 데이터 없음 · 랩/섹션/센서를 확인하세요.";
        panel.append(msg);
        plots.append(panel);
        continue;
      }
      const supported = series
        .map((s) =>
          s.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
        )
        .filter((s) => s.length > 1);
      const xmin = Math.max(
          ...supported.map((s) => Math.min(...s.map((p) => p.x))),
        ),
        xmax = Math.min(
          ...supported.map((s) => Math.max(...s.map((p) => p.x))),
        );
      if (!(xmax > xmin)) {
        const msg = document.createElement("p");
        msg.textContent = "선택 랩 사이에 공통 비교 범위가 없습니다.";
        panel.append(msg);
        plots.append(panel);
        continue;
      }
      const bins = Array.from({ length: 161 }, (_, i) => {
        const x = xmin + ((xmax - xmin) * i) / 160;
        return {
          x,
          ...bandQuantiles(
            series.map((s) => seriesValue(s, x)),
            bandLow,
            bandHigh,
            lightBandLow,
            lightBandHigh,
          ),
        };
      });
      const overlaySamples = overlaySeries.map((s) => ({
        ...s,
        values: bins.map((b) => ({ x: b.x, y: seriesValue(s.points, b.x) })),
      }));
      const scaleValues = valid
        .map((p) => p.y)
        .concat(
          overlaySamples
            .flatMap((s) => s.values.map((p) => p.y))
            .filter(Number.isFinite),
        );
      const lo = Math.floor(Math.min(...scaleValues) / 5) * 5,
        hi = Math.max(lo + 5, Math.ceil(Math.max(...scaleValues) / 5) * 5);
      const ns = "http://www.w3.org/2000/svg",
        svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 440 220");
      svg.setAttribute("aria-label", wheel + " 온도 중앙값과 분포");
      const add = (tag, attrs, text) => {
        const n = document.createElementNS(ns, tag);
        for (const k in attrs) n.setAttribute(k, attrs[k]);
        if (text !== undefined) n.textContent = text;
        svg.append(n);
        return n;
      };
      const sx = (x) => 45 + ((x - xmin) / (xmax - xmin || 1)) * 380,
        sy = (y) => 180 - ((y - lo) / (hi - lo)) * 160;
      for (let i = 0; i <= 4; i++) {
        const y = 20 + i * 40;
        add("line", { x1: 45, x2: 425, y1: y, y2: y, stroke: "#334558" });
        add(
          "text",
          { x: 1, y: y + 4, fill: "#bdcddd", "font-size": 11 },
          (hi - (i * (hi - lo)) / 4).toFixed(1),
        );
        add(
          "text",
          {
            x: 45 + i * 95,
            y: 202,
            fill: "#bdcddd",
            "font-size": 10,
            "text-anchor": "middle",
          },
          (xmin + (i * (xmax - xmin)) / 4).toFixed(
            axis.value === "time" ? 2 : 1,
          ),
        );
      }
      for (let i = 1; i < bins.length; i++) {
        const a = bins[i - 1],
          b = bins[i];
        if (!a.n || !b.n) continue;
        for (const [l, h, opacity] of [
          ["lightLow", "lightHigh", 0.16],
          ["q1", "q3", 0.35],
        ])
          if (a.n >= 2 && b.n >= 2)
            add("polygon", {
              points: `${sx(a.x)},${sy(a[l])} ${sx(b.x)},${sy(b[l])} ${sx(b.x)},${sy(b[h])} ${sx(a.x)},${sy(a[h])}`,
              fill: "#63b7ff",
              "fill-opacity": opacity,
            });
        add("line", {
          x1: sx(a.x),
          x2: sx(b.x),
          y1: sy(a.median),
          y2: sy(b.median),
          stroke: "#93e9ff",
          "stroke-width": 2,
        });
        const dot = add("circle", {
            cx: sx(b.x),
            cy: sy(b.median),
            r: 3,
            fill: "transparent",
          }),
          tip = document.createElementNS(ns, "title");
        tip.textContent = `${b.x.toFixed(2)} ${axis.value === "distance" ? "m" : "s"} · ${b.n}랩 · 중앙값 ${b.median.toFixed(1)}°C · ${bandLow}~${bandHigh}%: ${b.q1.toFixed(1)}~${b.q3.toFixed(1)}°C · 옅은 띠 ${lightBandLow}~${lightBandHigh}%: ${b.lightLow.toFixed(1)}~${b.lightHigh.toFixed(1)}°C · 최소~최대 ${b.min.toFixed(1)}~${b.max.toFixed(1)}°C`;
        dot.append(tip);
      }
      for (const s of overlaySamples) {
        let path = "",
          pen = false;
        for (const p of s.values) {
          if (!Number.isFinite(p.y)) {
            pen = false;
            continue;
          }
          path += (pen ? " L" : " M") + sx(p.x) + " " + sy(p.y);
          pen = true;
        }
        if (path) {
          const curve = add("path", {
            d: path,
            fill: "none",
            stroke: api.color(s.e),
            "stroke-width": 2.5,
            class: "selected-lap-curve",
            "data-lap": s.e.key,
          });
          const title = document.createElementNS(ns, "title");
          title.textContent = api.label(s.e);
          curve.append(title);
        }
      }
      const cursor = add("line", {
        y1: 20,
        y2: 180,
        stroke: "#fff",
        "stroke-width": 1.5,
        "stroke-dasharray": "4 3",
      });
      const cursorLabel = add("text", {
        x: 48,
        y: 12,
        fill: "#fff",
        "font-size": 10,
      });
      cursors.push({
        cursor,
        cursorLabel,
        sx,
        xmin,
        xmax,
        wheel,
        sensor: chosen[wheel],
      });
      panel.append(svg);
      const n = document.createElement("small");
      n.textContent = `${series.filter((s) => s.some((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).length}/${entries.length}랩 유효 · ${axis.value === "distance" ? "JSON 코스 기준 m" : "진입 후 s"} · °C`;
      panel.append(n);
      const legend = document.createElement("div");
      legend.className = "overlay-legend";
      for (const [kind, label] of [
        ["median", "중앙값 (50%)"],
        ["dark", `진한 띠 ${bandLow}~${bandHigh}%`],
        ["light", `옅은 띠 ${lightBandLow}~${lightBandHigh}%`],
      ]) {
        const item = document.createElement("span");
        item.className = "distribution-legend-item";
        const swatch = document.createElement("i");
        swatch.className = `distribution-swatch ${kind}`;
        swatch.setAttribute("aria-hidden", "true");
        const labelNode = document.createElement("span");
        labelNode.textContent = label;
        item.append(swatch, labelNode);
        legend.append(item);
      }
      for (const s of overlaySamples) {
        const item = document.createElement("span");
        item.style.color = api.color(s.e);
        item.textContent =
          "━ " +
          api.label(s.e) +
          (s.values.some((p) => Number.isFinite(p.y))
            ? ""
            : " · 유효 데이터 없음");
        legend.append(item);
      }
      panel.append(legend);
      plots.append(panel);
    }
    syncCursor();
    stamp = JSON.stringify([
      entries.map((e) => [e.key, api.scope(e)]),
      overlays.map((e) => [e.key, api.scope(e), api.color(e)]),
      axis.value,
      chosen,
    ]);
  }
  function selectedEntries() {
    return available().filter(
      (e) => selected.has(e.key) && e.session.resident !== false,
    );
  }
  function syncCursor() {
    const entries = selectedEntries(),
      entry = available().find((e) => e.key === api.reference()) || entries[0];
    for (const item of cursors) {
      let x = NaN;
      const scope = entry && api.scope(entry),
        t = scope?.start + api.time();
      if (
        scope &&
        !scope.error &&
        t <= scope.end &&
        api.time() >= 0 &&
        (axis.value === "time" ||
          entries.every((e) => api.course(e) === api.course(entry)))
      ) {
        if (axis.value === "time") x = api.time();
        else {
          const c = tyreChannels(entry.session.data.channels, item.wheel).find(
              (c) => Number(c.name.match(/\d+$/)[0]) === item.sensor,
            ),
            d = c && api.distance(entry, c);
          if (d) x = d.value(t * d.hz);
        }
      }
      const visible = Number.isFinite(x) && x >= item.xmin && x <= item.xmax;
      item.cursor.style.display = visible ? "" : "none";
      item.cursorLabel.textContent = visible
        ? `${api.label(entry)} · ${x.toFixed(2)} ${axis.value === "time" ? "s" : "m"}`
        : "";
      if (visible) {
        item.cursor.setAttribute("x1", item.sx(x));
        item.cursor.setAttribute("x2", item.sx(x));
      }
    }
  }
  return {
    refresh,
    entries: selectedEntries,
    duration: () =>
      Math.max(
        0,
        ...selectedEntries().map((e) => {
          const s = api.scope(e);
          return s.error ? 0 : s.end - s.start;
        }),
      ),
    snapshot: () => ({
      selected: [...selected],
      file,
      axis: axis.value,
      chosen,
      bandLow,
      bandHigh,
      lightBandLow,
      lightBandHigh,
    }),
    restore: (s) => {
      if (!s) return;
      selected = new Set(s.selected || []);
      if (!s.selected && s.ranges)
        for (const e of available()) {
          const r = s.ranges[e.session.name];
          if (
            r &&
            (e.lap.number ?? e.lapId) >= r.first &&
            (e.lap.number ?? e.lapId) <= r.last
          )
            selected.add(e.key);
        }
      listStamp = "";
      file = s.file || "";
      chosen = s.chosen || {};
      restoreBand(s);
      axis.value = s.axis === "time" ? "time" : "distance";
      stamp = "";
      refresh();
      select.value = file;
    },
  };
}
