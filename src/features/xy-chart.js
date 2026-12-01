import { interpolateChannel } from "./boundary-samples.js";
import { paintPlotGrid } from "./plot-grid.js";
// XY pairs use the lower-rate channel's actual sample times and nearest samples
// from the other channel. No interpolation; both samples must be inside the scope.
export function* xyPairs(x, y, start, end) {
  if (!x?.hz || !y?.hz) return;
  const slow = x.hz <= y.hz ? x : y;
  const stop = Math.min(end, x.count / x.hz, y.count / y.hz);
  for (
    let i = Math.ceil(start * slow.hz - 1e-7);
    i < Math.ceil(stop * slow.hz - 1e-7);
    i++
  ) {
    const time = i / slow.hz;
    const xi = Math.round(time * x.hz),
      yi = Math.round(time * y.hz);
    if (
      xi < 0 ||
      yi < 0 ||
      xi >= x.count ||
      yi >= y.count ||
      xi / x.hz < start - 1e-9 ||
      yi / y.hz < start - 1e-9 ||
      xi / x.hz >= end ||
      yi / y.hz >= end
    )
      continue;
    const xv = x.value(xi),
      yv = y.value(yi);
    if (Number.isFinite(xv) && Number.isFinite(yv))
      yield { x: xv, y: yv, time, xi, yi };
  }
}
export function drawXY(
  canvas,
  traces,
  from = 0,
  to = null,
  equal = true,
  mode = "scatter",
  view = null,
  grid = true,
) {
  const width = canvas.clientWidth,
    height = Math.max(80, canvas.clientHeight),
    dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.font = "11px Segoe UI";
  const active = traces.filter(
    (t) => !t.hidden && !t.error && t.xChannel?.hz && t.channel?.hz,
  );
  const maximum = active.reduce((v, t) => Math.max(v, t.end - t.start), 0),
    end = to === null ? maximum : Math.min(to, maximum);
  let xmin = Infinity,
    xmax = -Infinity,
    ymin = Infinity,
    ymax = -Infinity,
    count = 0;
  for (const t of active)
    for (const p of xyPlotPairs(
      t.xChannel,
      t.channel,
      t.start + from,
      Math.min(t.end, t.start + end),
    )) {
      xmin = Math.min(xmin, p.x);
      xmax = Math.max(xmax, p.x);
      ymin = Math.min(ymin, p.y);
      ymax = Math.max(ymax, p.y);
      count++;
    }
  if (!count) {
    paintPlotGrid(ctx, 64, 26, width - 18, height - 40, grid);
    ctx.fillStyle = "#9cabc3";
    ctx.fillText("표시 가능한 X·Y 데이터가 없습니다.", 16, 45);
    return { empty: true, maximum, end, from, xy: true };
  }
  let left = 64,
    right = width - 18,
    top = 26,
    bottom = height - 40;
  if (xmin === xmax) {
    xmin--;
    xmax++;
  }
  if (ymin === ymax) {
    ymin--;
    ymax++;
  }
  const sameUnit = active.every(
    (t) =>
      t.xChannel.unit === t.channel.unit &&
      t.channel.unit === active[0].channel.unit,
  );
  if (equal && sameUnit) {
    const limit =
      Math.max(Math.abs(xmin), Math.abs(xmax), Math.abs(ymin), Math.abs(ymax)) *
      1.05;
    xmin = ymin = -limit;
    xmax = ymax = limit;
    const size = Math.min(right - left, bottom - top);
    left += (right - left - size) / 2;
    right = left + size;
    bottom = top + size;
  } else {
    const px = (xmax - xmin) * 0.05,
      py = (ymax - ymin) * 0.05;
    xmin -= px;
    xmax += px;
    ymin -= py;
    ymax += py;
  }
  if (view) {
    ({ xmin, xmax, ymin, ymax } = clampXYView(view, {
      xmin,
      xmax,
      ymin,
      ymax,
    }));
  }
  const sx = (x) => left + ((x - xmin) / (xmax - xmin)) * (right - left),
    sy = (y) => bottom - ((y - ymin) / (ymax - ymin)) * (bottom - top);
  paintPlotGrid(ctx, left, top, right, bottom, grid);
  for (let k = 0; k <= 4; k++) {
    const x = xmin + ((xmax - xmin) * k) / 4,
      y = ymin + ((ymax - ymin) * k) / 4;
    ctx.fillStyle = "#acb9d0";
    ctx.textAlign = "center";
    ctx.fillText(Number(x.toPrecision(3)), sx(x), bottom + 16);
    ctx.textAlign = "right";
    ctx.fillText(Number(y.toPrecision(3)), left - 7, sy(y) + 4);
  }
  ctx.strokeStyle = "#94a8c0";
  ctx.beginPath();
  if (xmin <= 0 && xmax >= 0) {
    ctx.moveTo(sx(0), top);
    ctx.lineTo(sx(0), bottom);
  }
  if (ymin <= 0 && ymax >= 0) {
    ctx.moveTo(left, sy(0));
    ctx.lineTo(right, sy(0));
  }
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  for (const t of active) {
    ctx.fillStyle = t.color;
    ctx.globalAlpha = 0.6;
    const pixels = new Set();
    ctx.strokeStyle = t.color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    let previousTime = null;
    for (const p of xyPlotPairs(
      t.xChannel,
      t.channel,
      t.start + from,
      Math.min(t.end, t.start + end),
    )) {
      const x = Math.round(sx(p.x)),
        y = Math.round(sy(p.y)),
        key = y * width + x;
      if (mode !== "scatter") {
        if (
          previousTime !== null &&
          p.time - previousTime <= 1.5 / Math.min(t.channel.hz, t.xChannel.hz)
        )
          ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        previousTime = p.time;
      }
      if (mode === "line" || pixels.has(key)) continue;
      pixels.add(key);
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    if (mode !== "scatter") ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#c4d2e5";
  ctx.textAlign = "left";
  ctx.fillText(
    `Y: ${active[0].channel.name} [${active[0].channel.unit || "—"}]`,
    8,
    14,
  );
  ctx.textAlign = "center";
  ctx.fillText(
    `X: ${active[0].xChannel.name} [${active[0].xChannel.unit || "—"}]`,
    (left + right) / 2,
    height - 5,
  );
  return {
    xy: true,
    image: ctx.getImageData(0, 0, canvas.width, canvas.height),
    dpr,
    mode,
    left,
    right,
    top,
    bottom,
    xmin,
    xmax,
    ymin,
    ymax,
    count,
    maximum,
    from,
    end,
  };
}

export function* xyPlotPairs(x, y, start, end) {
  const point = (time) => ({
    x: interpolateChannel(x, time),
    y: interpolateChannel(y, time),
    time,
    xi: time * x.hz,
    yi: time * y.hz,
    interpolated: true,
  });
  const a = point(start);
  if (Number.isFinite(a.x) && Number.isFinite(a.y)) yield a;
  yield* xyPairs(x, y, start, end);
  const b = point(end);
  if (Number.isFinite(b.x) && Number.isFinite(b.y)) yield b;
}

// Keep zoomed views within the fitted data extent, including restored layouts.
export function clampXYView(view, bounds) {
  const result = {};
  for (const axis of ["x", "y"]) {
    const min = axis + "min",
      max = axis + "max";
    const extent = bounds[max] - bounds[min];
    if (
      !Number.isFinite(view[min]) ||
      !Number.isFinite(view[max]) ||
      view[max] <= view[min]
    ) {
      result[min] = bounds[min];
      result[max] = bounds[max];
      continue;
    }
    const width = Math.min(extent, view[max] - view[min]);
    result[min] = Math.max(
      bounds[min],
      Math.min(bounds[max] - width, view[min]),
    );
    result[max] = result[min] + width;
  }
  return result;
}
