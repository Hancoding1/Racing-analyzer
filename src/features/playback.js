import { interpolateChannel } from "./boundary-samples.js";
import { paintCursor } from "./overlay-chart.js";
export function sampleAt(trace, relative) {
  if (
    trace.error ||
    trace.hidden ||
    relative < 0 ||
    trace.start + relative > trace.end + 1e-9 ||
    !trace.channel?.hz
  )
    return null;
  if (relative === 0 || Math.abs(trace.start + relative - trace.end) < 1e-9) {
    const time = relative === 0 ? trace.start : trace.end,
      y = interpolateChannel(trace.channel, time),
      x = trace.xChannel ? interpolateChannel(trace.xChannel, time) : relative;
    return Number.isFinite(x) && Number.isFinite(y)
      ? {
          x,
          y,
          time,
          yi: time * trace.channel.hz,
          xi: trace.xChannel ? time * trace.xChannel.hz : null,
          interpolated: true,
        }
      : null;
  }
  const y = trace.channel,
    x = trace.xChannel,
    hz = x ? Math.min(x.hz, y.hz) : y.hz;
  if (!hz) return null;
  const time = Math.round((trace.start + relative) * hz) / hz;
  const yi = Math.round(time * y.hz),
    xi = x ? Math.round(time * x.hz) : null;
  if (
    yi < 0 ||
    yi >= y.count ||
    yi / y.hz < trace.start ||
    yi / y.hz >= trace.end
  )
    return null;
  if (
    x &&
    (xi < 0 ||
      xi >= x.count ||
      xi / x.hz < trace.start ||
      xi / x.hz >= trace.end)
  )
    return null;
  const yv = y.value(yi),
    xv = x ? x.value(xi) : relative;
  return Number.isFinite(yv) && Number.isFinite(xv)
    ? { x: xv, y: yv, time, yi, xi }
    : null;
}
export function paintPlayback(graph, relative) {
  const p = graph.plot,
    canvas = graph.elements.canvas;
  if (!p?.image || p.empty) return;
  const ctx = canvas.getContext("2d");
  ctx.putImageData(p.image, 0, 0);
  const inside = relative >= p.from && relative <= p.end;
  if (!p.xy && inside) paintCursor(canvas, p, relative);
  let markers = 0;
  for (const t of graph.resolved) {
    const output = graph.elements.legends.querySelector(
        `[data-value="${t.id}"]`,
      ),
      v = inside ? sampleAt(t, relative) : null;
    if (output) {
      output.textContent = v ? `${v.y.toFixed(2)} ${t.channel.unit||''}` : "—";
      output.title = v ? `X ${v.x.toFixed(2)} ${t.xChannel?.unit||'s'} · LD ${v.time.toFixed(3)} s` : '';
    }
    if (!v || !p.xy) continue;
    const x =
        p.left + ((v.x - p.xmin) / (p.xmax - p.xmin)) * (p.right - p.left),
      y = p.bottom - ((v.y - p.ymin) / (p.ymax - p.ymin)) * (p.bottom - p.top);
    if (x < p.left || x > p.right || y < p.top || y > p.bottom) continue;
    ctx.fillStyle = t.color;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    markers++;
  }
  canvas.dataset.playbackTime = relative.toFixed(3);
  canvas.dataset.playbackMarkers = markers;
  graph.elements.readout.textContent = `재생 ${relative.toFixed(3)} s`;
}
