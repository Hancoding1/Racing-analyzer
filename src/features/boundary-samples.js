// Interpolate only within existing source data, including samples outside a lap cut.
export function interpolateChannel(channel, time) {
  if (!channel?.hz || !Number.isFinite(time) || time < 0 || time > (channel.count - 1) / channel.hz)
    return NaN;
  const q = time * channel.hz,
    i = Math.floor(q),
    f = q - i,
    a = channel.value(i);
  if (f < 1e-9) return a;
  const b = channel.value(i + 1);
  return Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * f : NaN;
}
