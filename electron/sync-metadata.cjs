// 영상 안 시간, GPS, 가속도 데이터 읽기

function proto(b, depth = 0) {
  let p = 0,
    out = {};
  const vari = () => {
    let n = 0n,
      shift = 0n;
    for (let i = 0; i < 10; i++) {
      if (p >= b.length) throw Error("EOF");
      const v = b[p++];
      n |= BigInt(v & 127) << shift;
      if (v < 128) return Number(n);
      shift += 7n;
    }
    throw Error("varint");
  };
  while (p < b.length) {
    const key = vari(),
      field = key >>> 3,
      wire = key & 7;
    if (!field) throw Error("zero");
    let v;
    if (wire === 0) v = vari();
    else if (wire === 1) {
      v = b.readDoubleLE(p);
      p += 8;
    } else if (wire === 5) {
      v = b.readFloatLE(p);
      p += 4;
    } else if (wire === 2) {
      const n = vari();
      if (n > b.length - p) throw Error("len");
      const raw = b.subarray(p, p + n);
      p += n;
      v = { bytes: n, hex: raw.toString("hex").slice(0, 80) };
      if (raw.length && /^[\x20-\x7e\r\n\t]+$/.test(raw.toString("utf8"))) v = raw.toString("utf8");
      else if (depth < 8) {
        try {
          v = proto(raw, depth + 1);
        } catch {}
      }
    } else throw Error("wire");
    if (out[field] === undefined) out[field] = v;
    else {
      if (!Array.isArray(out[field])) out[field] = [out[field]];
      out[field].push(v);
    }
  }
  return out;
}
const fs = require("fs");
function inspect(file) {
  const fd = fs.openSync(file, "r"),
    size = fs.fstatSync(fd).size;
  function read(p, n) {
    if (
      !Number.isSafeInteger(p) ||
      !Number.isSafeInteger(n) ||
      n < 0 ||
      n > 32000000 ||
      p < 0 ||
      p + n > size
    )
      throw Error("Invalid MP4 bounds");
    const b = Buffer.alloc(n);
    if (fs.readSync(fd, b, 0, n, p) !== n) throw Error("Truncated MP4");
    return b;
  }
  function boxes(start, end) {
    const a = [];
    for (let p = start; p + 8 <= end;) {
      const b = read(p, Math.min(16, end - p));
      let n = b.readUInt32BE(0),
        h = 8;
      if (n === 1) {
        n = Number(b.readBigUInt64BE(8));
        h = 16;
      }
      if (!n) n = end - p;
      if (n < h || p + n > end) break;
      a.push({ type: b.toString("latin1", 4, 8), p: p + h, n: n - h });
      p += n;
    }
    return a;
  }
  function sub(b) {
    return b ? boxes(b.p, b.p + b.n) : [];
  }
  function payload(b) {
    return b ? read(b.p, b.n) : null;
  }
  function date(sec) {
    return sec ? new Date((sec - 2082844800) * 1000).toISOString() : null;
  }
  function gpmf(b) {
    const out = {};
    function walk(start, end, depth) {
      if (depth > 8) return;
      let scal = [];
      for (let p = start; p + 8 <= end;) {
        const key = b.toString("ascii", p, p + 4),
          type = b[p + 4],
          width = b[p + 5],
          count = b.readUInt16BE(p + 6),
          len = width * count,
          next = p + 8 + Math.ceil(len / 4) * 4;
        if (next > end || next <= p) break;
        if (key === "SCAL" && type === 108) {
          scal = [];
          for (let k = 0; k < len; k += 4) scal.push(b.readInt32BE(p + 8 + k));
        }
        if (key === "GPS5" && type === 108 && width >= 20) {
          out.position = {
            lat: b.readInt32BE(p + 8) / (scal[0] || 1e7),
            lon: b.readInt32BE(p + 12) / (scal[1] || 1e7),
            speed: b.readInt32BE(p + 20) / (scal[3] || 1000),
          };
        }
        if (type === 0) walk(p + 8, p + 8 + len, depth + 1);
        else if (["GPSU", "DVNM", "GPSF", "GPS5", "GPS9", "ACCL", "GYRO"].includes(key)) {
          out[key] =
            key === "GPSF" && len === 4
              ? b.readUInt32BE(p + 8)
              : [67, 99, 85].includes(type)
                ? b
                    .toString("ascii", p + 8, p + 8 + len)
                    .replace(/\0/g, "")
                    .trim()
                : { type: String.fromCharCode(type), count, width };
        }
        p = next;
      }
    }
    walk(0, b.length, 0);
    return out;
  }
  function decode(b, codec) {
    if (codec === "djmd") {
      const p = proto(b),
        q = p[3]?.[2]?.[9],
        a = p[3]?.[2]?.[10];
      return {
        quaternion: q ? [q[1] || 0, q[2] || 0, q[3] || 0, q[4] || 0] : null,
        acc: a ? [a[2] || 0, a[3] || 0, a[4] || 0] : null,
      };
    }
    const out = gpmf(b);
    function walk(start, end, depth) {
      if (depth > 8) return;
      let scale = [];
      for (let p = start; p + 8 <= end;) {
        const key = b.toString("ascii", p, p + 4),
          type = b[p + 4],
          width = b[p + 5],
          count = b.readUInt16BE(p + 6),
          len = width * count,
          next = p + 8 + Math.ceil(len / 4) * 4;
        if (next > end || next <= p) break;
        if (key === "SCAL" && type === 108)
          for (let k = 0; k + 4 <= len; k += 4) scale.push(b.readInt32BE(p + 8 + k));
        if (["ACCL", "GYRO"].includes(key) && type === 115 && width === 6 && count) {
          out[key === "ACCL" ? "acc" : "gyro"] = Array.from({ length: 10 }, (_, j) => {
            const first = Math.floor((j * count) / 10),
              last = Math.floor(((j + 1) * count) / 10);
            return Array.from({ length: 3 }, (_, k) => {
              let sum = 0;
              for (let i = first; i < last; i++)
                sum += b.readInt16BE(p + 8 + i * 6 + k * 2) / (scale[k] || scale[0] || 1);
              return last > first ? sum / (last - first) : null;
            });
          });
        }
        if (type === 0) walk(p + 8, p + 8 + len, depth + 1);
        p = next;
      }
    }
    walk(0, b.length, 0);
    return out;
  }
  try {
    const top = boxes(0, size),
      moov = top.find((b) => b.type === "moov"),
      children = sub(moov),
      mv = payload(children.find((b) => b.type === "mvhd"));
    let creation = null,
      duration = null;
    if (mv) {
      const v = mv[0];
      creation = date(v ? Number(mv.readBigUInt64BE(4)) : mv.readUInt32BE(4));
      duration = v
        ? Number(mv.readBigUInt64BE(24)) / mv.readUInt32BE(20)
        : mv.readUInt32BE(16) / mv.readUInt32BE(12);
    }
    const tracks = [];
    for (const tr of children.filter((b) => b.type === "trak")) {
      const mdia = sub(tr).find((b) => b.type === "mdia"),
        m = sub(mdia),
        hd = payload(m.find((b) => b.type === "hdlr")),
        stbl = sub(m.find((b) => b.type === "minf")).find((b) => b.type === "stbl"),
        st = sub(stbl),
        sd = payload(st.find((b) => b.type === "stsd")),
        codec = sd?.toString("ascii", 12, 16),
        t = { handler: hd?.toString("ascii", 8, 12), codec };
      if (codec === "gpmd" || codec === "djmd") {
        const sz = payload(st.find((b) => b.type === "stsz")),
          coBox = st.find((b) => b.type === "stco" || b.type === "co64"),
          co = payload(coBox);
        if (sz && co && sz.readUInt32BE(8) > 0) {
          const n = sz.readUInt32BE(4) || sz.readUInt32BE(12),
            offset = coBox.type === "co64" ? Number(co.readBigUInt64BE(8)) : co.readUInt32BE(8);
          if (n < 2000000) {
            t.firstPacket = decode(read(offset, n), codec);
            t.sampleCount = sz.readUInt32BE(8);
            const sc = payload(st.find((b) => b.type === "stsc")),
              ts = payload(st.find((b) => b.type === "stts")),
              mh = payload(m.find((b) => b.type === "mdhd")),
              scale = mh[0] ? mh.readUInt32BE(20) : mh.readUInt32BE(12),
              deltas = [];
            if (sz.readUInt32BE(8) > 3000000) throw Error("Metadata sample limit exceeded");
            if (ts)
              for (let j = 0; j < ts.readUInt32BE(4); j++)
                for (let k = 0; k < ts.readUInt32BE(8 + j * 8); k++)
                  deltas.push(ts.readUInt32BE(12 + j * 8));
            let index = 0,
              elapsed = 0;
            t.gps = [];
            t.imu = [];
            t.quaternions = [];
            for (let chunk = 1; chunk <= co.readUInt32BE(4); chunk++) {
              let per = 0;
              for (let j = 0; j < sc.readUInt32BE(4); j++) {
                if (sc.readUInt32BE(8 + j * 12) > chunk) break;
                per = sc.readUInt32BE(12 + j * 12);
              }
              let pos =
                coBox.type === "co64"
                  ? Number(co.readBigUInt64BE(8 + (chunk - 1) * 8))
                  : co.readUInt32BE(8 + (chunk - 1) * 4);
              for (let k = 0; k < per && index < t.sampleCount; k++, index++) {
                const bytes = sz.readUInt32BE(4) || sz.readUInt32BE(12 + index * 4),
                  packet =
                    codec === "djmd" && index % 6 !== 0 ? {} : decode(read(pos, bytes), codec);
                if (packet.GPSU && [2, 3].includes(packet.GPSF)) {
                  const g = {
                    utc: packet.GPSU,
                    fix: packet.GPSF,
                    t: elapsed / scale,
                    ...packet.position,
                  };
                  if (!t.firstValidGPS) t.firstValidGPS = g;
                  t.gps.push(g);
                }
                if (codec === "gpmd" && packet.acc)
                  for (let j = 0; j < 10; j++)
                    t.imu.push([
                      elapsed / scale + (((j + 0.5) / 10) * deltas[index]) / scale,
                      ...packet.acc[j],
                    ]);
                if (packet.quaternion) t.quaternions.push([elapsed / scale, ...packet.quaternion]);
                pos += bytes;
                elapsed += deltas[index] || 0;
              }
            }
          }
        }
      }
      tracks.push(t);
    }
    return {
      file,
      size,
      creationRawAsUTC: creation,
      durationSeconds: duration,
      tracks,
      udtaTags: sub(children.find((b) => b.type === "udta")).map((b) => b.type),
    };
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { inspect };
