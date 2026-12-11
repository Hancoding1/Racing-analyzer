

export async function calculateStatistics(channel, shouldCancel = () => false) {
  let min = Infinity,
    max = -Infinity,
    mean = 0,
    valid = 0;
  for (let start = 0; start < channel.count; start += 100000) {
    if (shouldCancel()) return null;
    for (let i = start; i < Math.min(start + 100000, channel.count); i++) {
      const x = channel.value(i);
      if (Number.isFinite(x)) {
        min = Math.min(min, x);
        max = Math.max(max, x);
        valid++;
        mean += (x - mean) / valid;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return { min, max, mean, valid };
}
