import { interpolateChannel } from "./boundary-samples.js";
import { paintPlotGrid } from "./plot-grid.js";
import { sampleRange } from "./laps.js";
import { formatNumber as fmt } from "../format.js";
export function drawOverlay(
  canvas,
  traces,
  from = 0,
  to = null,
  _equal = true,
  _style = "line",
  _view = null,
  grid = true,
) {
  const width = canvas.clientWidth,
    height = Math.max(80, canvas.clientHeight),
    dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const active = traces.filter(
    (t) => !t.hidden && !t.error && t.end > t.start && t.channel.hz > 0,
  );
  const units = [...new Set(active.map((t) => t.channel.unit || "단위 없음"))];
  const left = 62 * Math.max(1, units.length),
    right = Math.max(left + 10, width - 18),
    top = 24,
    bottom = height - 28;
  const maximum = active.reduce((v, t) => Math.max(v, t.end - t.start), 0),
    end = to === null ? maximum : Math.min(to, maximum);
  ctx.font = "11px Segoe UI";
  ctx.fillStyle = "#9cabc3";
  if (!active.length || end <= from) {
    paintPlotGrid(ctx, left, top, right, bottom, grid);
    ctx.fillText("파일과 랩을 선택하세요.", left + 10, top + 20);
    return { left, right, from, end, empty: true };
  }
  const groups = new Map(
      units.map((u) => [u, { min: Infinity, max: -Infinity }]),
    ),
    lines = [];
  for (const t of active) {
    const r = sampleRange(
        t.channel,
        t.start + from,
        Math.min(t.end, t.start + end),
      ),
      points = [],
      step = Math.max(1, Math.ceil(r.count / Math.max(1, right - left)));
    for (let i = r.from; i < r.to; i += step) {
      let min = Infinity,
        max = -Infinity,
        mi = i,
        ma = i;
      for (let j = i; j < Math.min(i + step, r.to); j++) {
        const v = t.channel.value(j);
        if (Number.isFinite(v)) {
          if (v < min) {
            min = v;
            mi = j;
          }
          if (v > max) {
            max = v;
            ma = j;
          }
        }
      }
      if (min !== Infinity) {
        const g = groups.get(t.channel.unit || "단위 없음");
        g.min = Math.min(g.min, min);
        g.max = Math.max(g.max, max);
        points.push(
          ...(mi <= ma
            ? [
                [mi, min],
                [ma, max],
              ]
            : [
                [ma, max],
                [mi, min],
              ]),
        );
      } else points.push([i, NaN]);
    }
    const bounds = [t.start + from, Math.min(t.end, t.start + end)];
    for (const [index, time] of bounds.entries()) {
      const value = interpolateChannel(t.channel, time);
      if (Number.isFinite(value)) {
        const item = [time * t.channel.hz, value];
        if (index === 0) points.unshift(item);
        else points.push(item);
        const scale = groups.get(t.channel.unit || "단위 없음");
        scale.min = Math.min(scale.min, value);
        scale.max = Math.max(scale.max, value);
      }
    }
    lines.push({ t, points });
  }
  for (const g of groups.values())
    if (g.min === g.max) {
      g.min--;
      g.max++;
    }
  paintPlotGrid(ctx, left, top, right, bottom, grid);
  units.forEach((u, index) => {
    const g = groups.get(u),
      axis = left - index * 62 - 8;
    ctx.fillStyle = "#acb9d0";
    ctx.textAlign = "right";
    ctx.fillText(u.slice(0, 10), axis, 12);
    for (let k = 0; k <= 4; k++) {
      const v = g.min + ((g.max - g.min) * k) / 4;
      ctx.fillText(
        Number.isFinite(v) ? Number(v.toPrecision(4)).toString() : "—",
        axis,
        bottom - ((bottom - top) * k) / 4 + 4,
      );
    }
  });
  for (const { t, points } of lines) {
    const g = groups.get(t.channel.unit || "단위 없음");
    ctx.strokeStyle = t.color;
    ctx.lineWidth = 1.6;
    ctx.setLineDash(t.dash || []);
    ctx.beginPath();
    let connected = false;
    for (const [i, value] of points) {
      if (!Number.isFinite(value)) {
        connected = false;
        continue;
      }
      const x =
          left +
          ((i / t.channel.hz - t.start - from) / (end - from)) * (right - left),
        y = bottom - ((value - g.min) / (g.max - g.min)) * (bottom - top);
      if (connected) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      connected = true;
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (let k = 0; k <= 4; k++) {
    ctx.textAlign = k === 0 ? "left" : k === 4 ? "right" : "center";
    ctx.fillStyle = "#9cabc3";
    ctx.fillText(
      (from + ((end - from) * k) / 4).toFixed(2) + " s",
      left + ((right - left) * k) / 4,
      height - 8,
    );
  }
  return {
    left,
    right,
    from,
    end,
    maximum,
    scales: Object.fromEntries(groups),
    image: ctx.getImageData(0, 0, canvas.width, canvas.height),
    dpr,
    top,
    bottom,
  };
}
export function paintCursor(canvas, plot, relative) {
  if (!plot?.image || plot.end <= plot.from) return;
  const ctx = canvas.getContext("2d");
  ctx.putImageData(plot.image, 0, 0);
  ctx.strokeStyle = "#ffffff88";
  ctx.lineWidth = 1;
  ctx.beginPath();
  const x =
    plot.left +
    ((relative - plot.from) / (plot.end - plot.from)) *
      (plot.right - plot.left);
  ctx.moveTo(x, plot.top);
  ctx.lineTo(x, plot.bottom);
  ctx.stroke();
}
