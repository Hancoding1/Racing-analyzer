import { SETTINGS } from "../config.js";
import { formatNumber as fmt } from "../format.js";
import { sampleRange } from "./laps.js";
export function drawChart(
  canvas,
  c,
  start,
  end,
  origin = 0,
  color = SETTINGS.chartColor,
) {
  const w = canvas.clientWidth,
    h = SETTINGS.chartHeight,
    dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.height = h + "px";
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const left = 76,
    right = w - 18,
    top = 16,
    bottom = h - 32,
    width = Math.max(1, right - left);
  ctx.font = "12px Segoe UI";
  ctx.fillStyle = "#99acc4";
  const r = sampleRange(c, start, end),
    points = [];
  let low = Infinity,
    high = -Infinity;
  if (c.error || !c.hz || !r.count) {
    ctx.fillText(
      c.error ||
        (!c.hz
          ? "Hz 정보 없음 — 시간축 표시 불가"
          : "선택 구간에 샘플이 없습니다."),
      left,
      70,
    );
    return { left, right };
  }
  const step = Math.max(1, Math.ceil(r.count / width));
  for (let i = r.from; i < r.to; i += step) {
    let min = Infinity,
      max = -Infinity,
      mini = i,
      maxi = i;
    for (let j = i; j < Math.min(i + step, r.to); j++) {
      const value = c.value(j);
      if (!Number.isFinite(value)) continue;
      if (value < min) {
        min = value;
        mini = j;
      }
      if (value > max) {
        max = value;
        maxi = j;
      }
    }
    if (min !== Infinity) {
      low = Math.min(low, min);
      high = Math.max(high, max);
      points.push(
        ...(mini <= maxi
          ? [
              [mini, min],
              [maxi, max],
            ]
          : [
              [maxi, max],
              [mini, min],
            ]),
      );
    } else points.push([i, NaN]);
  }
  if (low === Infinity) {
    ctx.fillText("유효한 값이 없습니다.", left, 70);
    return { left, right };
  }
  if (low === high) {
    low -= 1;
    high += 1;
  }
  const x = (i) => left + ((i / c.hz - start) / (end - start)) * width,
    y = (v) => bottom - ((v - low) / (high - low)) * (bottom - top);
  ctx.font = "11px Segoe UI";
  for (let k = 0; k <= 4; k++) {
    const v = low + ((high - low) * k) / 4,
      yy = y(v);
    ctx.strokeStyle = "#293446";
    ctx.beginPath();
    ctx.moveTo(left, yy);
    ctx.lineTo(right, yy);
    ctx.stroke();
    ctx.fillStyle = "#99acc4";
    ctx.textAlign = "right";
    ctx.fillText(Number(v.toPrecision(5)).toString(), left - 10, yy + 4);
  }
  for (let k = 0; k <= 4; k++) {
    const xx = left + (width * k) / 4;
    ctx.fillStyle = "#99acc4";
    ctx.textAlign = k === 0 ? "left" : k === 4 ? "right" : "center";
    ctx.fillText(
      fmt(start - origin + ((end - start) * k) / 4) + " s",
      xx,
      h - 9,
    );
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  let connected = false;
  for (const [i, v] of points) {
    if (!Number.isFinite(v)) {
      connected = false;
      continue;
    }
    if (connected) ctx.lineTo(x(i), y(v));
    else ctx.moveTo(x(i), y(v));
    connected = true;
  }
  ctx.stroke();
  if (r.count === 1) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x(r.from), y(c.value(r.from)), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return { left, right };
}
