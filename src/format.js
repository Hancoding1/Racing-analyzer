// 화면에 표시할 숫자와 랩타임의 자릿수를 맞춘다.

export function formatNumber(value) {
  return Number.isFinite(value)
    ? Number(value.toPrecision(9)).toLocaleString("en-US", {
        maximumFractionDigits: 9,
      })
    : String(value);
}

export function formatLapTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const total = Math.round(seconds * 1000),
    minutes = Math.floor(total / 60000),
    secs = Math.floor((total % 60000) / 1000),
    ms = total % 1000;
  return `${minutes}분 ${String(secs).padStart(2, "0")}초 ${String(ms).padStart(3, "0")}`;
}
