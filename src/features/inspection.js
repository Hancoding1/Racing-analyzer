import { interpolateChannel } from "./boundary-samples.js";
import { xyPlotPairs } from "./xy-chart.js";
import { sampleRange } from "./laps.js";
export function nearestTime(traces, plot, px, py) {
  let best = null,
    distance = Infinity;
  for (const trace of traces) {
    if (trace.hidden || trace.error || !trace.channel?.hz) continue;
    const channel = trace.channel,
      scale = plot.scales?.[channel.unit || "단위 없음"];
    if (!scale || !(scale.max > scale.min)) continue;
    const range = sampleRange(
      channel,
      trace.start + plot.from,
      Math.min(trace.end, trace.start + plot.end),
    );
    const indices = [
      trace.start * channel.hz + plot.from * channel.hz,
      ...Array.from(
        { length: range.to - range.from },
        (_, j) => range.from + j,
      ),
      Math.min(trace.end, trace.start + plot.end) * channel.hz,
    ];
    for (const i of indices) {
      const time = i / channel.hz,
        value = Number.isInteger(i)
          ? channel.value(i)
          : interpolateChannel(channel, time);
      if (!Number.isFinite(value)) continue;
      const x =
          plot.left +
          ((time - trace.start - plot.from) / (plot.end - plot.from)) *
            (plot.right - plot.left),
        y =
          plot.bottom -
          ((value - scale.min) / (scale.max - scale.min)) *
            (plot.bottom - plot.top);
      if (x < plot.left || x > plot.right || y < plot.top || y > plot.bottom)
        continue;
      const d = (x - px) ** 2 + (y - py) ** 2;
      if (d < distance) {
        distance = d;
        best = {
          trace,
          point: {
            x: time - trace.start,
            y: value,
            time,
            yi: i,
            interpolated: !Number.isInteger(i),
          },
          px: x,
          py: y,
          distance: Math.sqrt(d),
        };
      }
    }
  }
  return best;
}
export function nearestXY(traces, plot, px, py) {
  let best = null,
    distance = Infinity;
  for (const trace of traces) {
    if (trace.hidden || trace.error || !trace.xChannel) continue;
    for (const point of xyPlotPairs(
      trace.xChannel,
      trace.channel,
      trace.start + plot.from,
      Math.min(trace.end, trace.start + plot.end),
    )) {
      if (
        point.x < plot.xmin ||
        point.x > plot.xmax ||
        point.y < plot.ymin ||
        point.y > plot.ymax
      )
        continue;
      const x =
          plot.left +
          ((point.x - plot.xmin) / (plot.xmax - plot.xmin)) *
            (plot.right - plot.left),
        y =
          plot.bottom -
          ((point.y - plot.ymin) / (plot.ymax - plot.ymin)) *
            (plot.bottom - plot.top),
        d = (x - px) ** 2 + (y - py) ** 2;
      if (d < distance) {
        distance = d;
        best = { trace, point, px: x, py: y, distance: Math.sqrt(d) };
      }
    }
  }
  return best;
}
