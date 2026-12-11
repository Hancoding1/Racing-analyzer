// 유효한 채널 값으로 최솟값, 최댓값, 평균 등 기본 통계를 계산한다.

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
