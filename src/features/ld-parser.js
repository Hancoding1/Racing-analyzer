// LD 파일의 바이너리를 읽어 채널 이름, 단위, 기록 주파수와 샘플 값을 꺼낸다.

// MoTeC LD binary layout reference: https://github.com/gotzl/ldparser
// Distributed under GPL-3.0-or-later; see LICENSE.
export function parseLD(buffer) {
  let v = new DataView(buffer);
  const bounds = (p, n) => {
    if (!Number.isSafeInteger(p) || p < 0 || p + n > v.byteLength)
      throw new Error(
        "파일 범위를 벗어난 데이터입니다. 파일이 손상되었거나 지원하지 않는 LD 형식입니다.",
      );
  };
  bounds(0, 176);
  if (v.getUint32(0, true) !== 0x40) throw new Error("지원하는 MoTeC LD 파일의 헤더가 아닙니다.");
  const u32 = (p) => {
    bounds(p, 4);
    return v.getUint32(p, true);
  };
  const u16 = (p) => v.getUint16(p, true),
    i16 = (p) => v.getInt16(p, true);
  const str = (p, n) => {
    bounds(p, n);
    const a = new Uint8Array(buffer, p, n);
    const end = a.indexOf(0);
    return new TextDecoder("windows-1252").decode(end < 0 ? a : a.subarray(0, end)).trim();
  };
  const meta = {
    date: str(94, 16),
    time: str(126, 16),
    driver: str(158, 64),
    vehicle: str(222, 64),
    venue: str(350, 64),
  };
  const channels = [],
    seen = new Set();
  let p = u32(8);
  while (p) {
    if (seen.has(p)) throw new Error("채널 목록이 순환합니다. 손상된 파일일 수 있습니다.");
    if (channels.length >= 20000) throw new Error("채널 수가 안전 한도(20,000개)를 초과합니다.");
    seen.add(p);
    bounds(p, 84);
    const c = {
      id: channels.length,
      name: str(p + 32, 32),
      short: str(p + 64, 8),
      unit: str(p + 72, 12),
      ptr: u32(p + 8),
      count: u32(p + 12),
      kind: u16(p + 18),
      width: u16(p + 20),
      hz: u16(p + 22),
      shift: i16(p + 24),
      mul: i16(p + 26),
      scale: i16(p + 28),
      dec: i16(p + 30),
    };
    c.name = c.name || "(이름 없는 채널)";
    const integer = [0, 3, 5].includes(c.kind) && [2, 4].includes(c.width);
    const float = c.kind === 7 && [2, 4].includes(c.width);
    const double = c.kind === 8 && c.width === 8;
    c.type = integer
      ? "int" + c.width * 8
      : float
        ? "float" + c.width * 8
        : double
          ? "float64"
          : "unknown";
    c.error = !(integer || float || double)
      ? `미지원 데이터 형식 (${c.kind}, ${c.width})`
      : c.scale === 0
        ? "변환 계수 scale이 0입니다."
        : null;
    if (!c.error) {
      try {
        bounds(c.ptr, c.count * c.width);
      } catch (e) {
        c.error = e.message;
      }
    }
    c.raw = (i) => {
      if (!v) return NaN;
      if (c.error) throw new Error(c.error);
      if (!Number.isInteger(i) || i < 0 || i >= c.count) throw new Error("샘플 범위 오류");
      const pos = c.ptr + i * c.width;
      if (integer) return c.width === 2 ? v.getInt16(pos, true) : v.getInt32(pos, true);
      if (double) return v.getFloat64(pos, true);
      if (c.width === 4) return v.getFloat32(pos, true);
      const h = v.getUint16(pos, true),
        s = h & 32768 ? -1 : 1,
        e = (h >> 10) & 31,
        f = h & 1023;
      return e === 31
        ? f
          ? NaN
          : s * Infinity
        : s * (e === 0 ? f * 2 ** -24 : (1 + f / 1024) * 2 ** (e - 15));
    };
    c.value = (i) => ((c.raw(i) / c.scale) * 10 ** -c.dec + c.shift) * c.mul;
    channels.push(c);
    p = u32(p + 4);
  }
  if (!channels.length) throw new Error("읽을 수 있는 채널이 없습니다.");
  return {
    meta,
    channels,
    release: () => {
      v = null;
      buffer = null;
    },
  };
}
