import { renderRunConditionsSummary } from "./run-summary.js";
export function tyreChannels(channels, wheel) {
  return channels
    .filter(
      (c) =>
        !c.error &&
        c.hz > 0 &&
        new RegExp("^" + wheel + "\\s+Temp\\s*\\d+$", "i").test(c.name.trim()),
    )
    .sort(
      (a, b) =>
        Number(a.name.match(/\d+$/)[0]) - Number(b.name.match(/\d+$/)[0]),
    );
}
export function tyreSample(channel, time) {
  if (
    !channel ||
    !Number.isFinite(time) ||
    time < 0 ||
    time >= channel.count / channel.hz
  )
    return null;
  const index = Math.floor(time * channel.hz + 1e-9),
    value = channel.value(index);
  return Number.isFinite(value) ? { value, time: index / channel.hz } : null;
}
export function tyreColor(value, low, high) {
  if (!Number.isFinite(value) || !(high > low)) return "#344253";
  const f = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return `hsl(${240 * (1 - f)} 85% 50%)`;
}
export function createTyreView(api) {
  const host = document.getElementById("tyreView");
  host.innerHTML = `<div class="tyre-controls"><strong>타이어 온도</strong><select id="tyreLap" aria-label="타이어 온도를 볼 랩"></select><label>색 범위 <input id="tyreLow" type="number" value="20" aria-label="온도 색상 최솟값"> ~ <input id="tyreHigh" type="number" value="120" aria-label="온도 색상 최댓값"> °C</label></div><div id="tyreMessage" role="status"></div><section id="tyreRunSummary" class="run-summary" aria-label="현재 파일 주행 조건"></section><div class="tyre-car"><div class="tyre-direction">↑ 차량 앞쪽</div><div class="tyre-wheels"></div></div><div class="tyre-scale"><span id="tyreLowLabel">20 °C</span><div></div><span id="tyreHighLabel">120 °C</span></div><p class="tyre-help">번호순 센서 구간 · 각 타이어의 좌우 반전으로 설치 방향에 맞추세요. 실제 폭·위치는 확인되지 않았습니다.<br>원본 샘플 유지(다음 측정까지 같은 값) · 회색: 데이터 없음 / 단위 미확인 · 색은 온도이며 적정 온도 판정이 아닙니다.</p>`;
  const detach = document.createElement("button");
  detach.textContent = "별도 창";
  detach.id = "detachTyres";
  detach.disabled = !window.ldPlotWindows;
  detach.title = "설치 버전에서 다른 모니터로 이동할 수 있습니다";
  detach.onclick = () => window.ldPlotWindows?.open(-1);
  host.querySelector(".tyre-controls").append(detach);
  const by = (id) => document.getElementById(id),
    wheels = ["FL", "FR", "RL", "RR"],
    tiles = new Map();
  let signature = "",
    entryKey = "",
    reversed = {},
    low = 20,
    high = 120;
  for (const wheel of wheels) {
    const card = document.createElement("section");
    card.className = "tyre-card";
    const title = document.createElement("div");
    title.className = "tyre-title";
    title.innerHTML = `<strong>${wheel} · ${{ FL: "앞 왼쪽", FR: "앞 오른쪽", RL: "뒤 왼쪽", RR: "뒤 오른쪽" }[wheel]}</strong><label><input type="checkbox" aria-label="${wheel} 센서 좌우 반전"> 좌우 반전</label>`;
    const strip = document.createElement("div");
    strip.className = "tyre-strip";
    strip.setAttribute("aria-label", wheel + " 온도 센서");
    const note = document.createElement("small");
    const graph = document.createElement("button");
    graph.textContent = wheel + " 전체 센서 그래프";
    graph.className = "tyre-all-sensors";
    graph.dataset.tyreGraph = wheel;
    graph.onclick = (event) => api.graph?.(wheel, api.entries().find(e => e.key === entryKey), {detached: event?.detached === true});
    card.append(title, strip, note, graph);
    host.querySelector(".tyre-wheels").append(card);
    title.querySelector("input").dataset.tyreMirror = wheel;
    title.querySelector("input").onchange = () => {
      reversed[wheel] = title.querySelector("input").checked;
      signature = "";
      refresh();
    };
    tiles.set(wheel, {
      strip,
      note,
      checkbox: title.querySelector("input"),
      cells: [],
    });
  }
  by("tyreLap").onchange = () => {
    entryKey = by("tyreLap").value;
    signature = "";
    refresh();
  };
  for (const id of ["tyreLow", "tyreHigh"])
    by(id).onchange = () => {
      const l = Number(by("tyreLow").value),
        h = Number(by("tyreHigh").value);
      if (
        by("tyreLow").value !== "" &&
        by("tyreHigh").value !== "" &&
        Number.isFinite(l) &&
        Number.isFinite(h) &&
        h > l
      ) {
        low = l;
        high = h;
      } else {
        by("tyreLow").value = low;
        by("tyreHigh").value = high;
      }
      refresh();
    };
  function refresh(force = false) {
    if (host.hidden && !force) return;
    const entries = api.entries();
    if (!entries.some((e) => e.key === entryKey))
      entryKey = entries[0]?.key || "";
    const entry = entries.find((e) => e.key === entryKey),
      channels = entry?.session.data.channels || [];
    renderRunConditionsSummary(by("tyreRunSummary"),entry?.session||api.current?.());
    const next =
      entries.map((e) => e.key + api.label(e)).join("|") +
      entryKey +
      JSON.stringify(reversed);
    if (next !== signature) {
      signature = next;
      by("tyreLap").replaceChildren();
      for (const e of entries) {
        const o = document.createElement("option");
        o.value = e.key;
        o.textContent = api.label(e);
        by("tyreLap").append(o);
      }
      by("tyreLap").value = entryKey;
      for (const wheel of wheels) {
        const tile = tiles.get(wheel),
          list = tyreChannels(channels, wheel);
        if (reversed[wheel]) list.reverse();
        tile.strip.replaceChildren();
        tile.cells = [];
        for (const [sensorIndex, channel] of list.entries()) {
          const cell = document.createElement("div");
          cell.className = "tyre-cell";
          cell.style.setProperty("--sensor-index", sensorIndex);
          cell.style.setProperty("--sensor-count", list.length);
          const number = document.createElement("span");
          number.textContent = channel.name.match(/\d+$/)[0];
          const value = document.createElement("strong");
          const leader = document.createElement("i");
          leader.className = "tyre-leader";
          cell.append(number, leader, value);
          tile.strip.append(cell);
          tile.cells.push({ channel, cell, value });
        }
        if (!list.length) tile.strip.textContent = "온도 채널 없음";
        tile.note.textContent = list.length
          ? `${list.length}개 센서 · ${[...new Set(list.map((c) => c.hz))].join("/")} Hz`
          : "";
      }
    }
    const scope = entry ? api.scope(entry) : null,
      relative = api.time(),
      time = scope?.start + relative;
    const valid = scope && !scope.error && relative >= 0 && time <= scope.end;
    by("tyreMessage").textContent = !entry
      ? "왼쪽에서 확인할 랩을 체크하세요."
      : scope?.error ||
        (!valid
          ? "선택 랩/섹션의 재생 범위를 벗어났습니다."
          : `구간 ${relative.toFixed(2)} s · LD ${time.toFixed(2)} s`);
    for (const tile of tiles.values())
      for (const { channel, cell, value } of tile.cells) {
        const sample = valid ? tyreSample(channel, time) : null;
        const unit = channel.unit.trim(),
          celsius = /^(c|°c|degc|celsius)$/i.test(unit),
          fahrenheit = /^(f|°f|degf)$/i.test(unit);
        const temp =
          sample &&
          (celsius
            ? sample.value
            : fahrenheit
              ? ((sample.value - 32) * 5) / 9
              : null);
        cell.style.background = tyreColor(temp ?? NaN, low, high);
        value.textContent = sample
          ? `${(temp ?? sample.value).toFixed(1)}${temp === null ? "?" : "°"}`
          : "—";
        cell.title = `${channel.name}\n${sample ? sample.value.toFixed(2) + " " + (unit || "(단위 없음)") + " · 원본 " + sample.time.toFixed(2) + " s" : "유효 데이터 없음"}`;
      }
    by("tyreLowLabel").textContent = low + " °C";
    by("tyreHighLabel").textContent = high + " °C";
  }
  return {
    refresh,
    snapshot: () => ({ entryKey, reversed, low, high }),
    restore: (s) => {
      if (!s) return;
      entryKey = s.entryKey || "";
      reversed = s.reversed || {};
      if (Number.isFinite(s.low) && Number.isFinite(s.high) && s.high > s.low) {
        low = s.low;
        high = s.high;
      }
      by("tyreLow").value = low;
      by("tyreHigh").value = high;
      for (const w of wheels) tiles.get(w).checkbox.checked = !!reversed[w];
      signature = "";
      refresh();
    },
  };
}
