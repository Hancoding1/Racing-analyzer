// 저장된 경로가 없으면 D, E 드라이브 바꿔서 찾기

const fs = require("node:fs/promises");

function candidates(filename) {
  if (typeof filename !== "string") throw new TypeError("Invalid file path");
  const match = /^([de]):[\\/]/i.exec(filename);
  return match
    ? [filename, (match[1].toUpperCase() === "E" ? "D" : "E") + filename.slice(1)]
    : [filename];
}

async function resolveDrivePath(filename, stat = fs.stat) {
  let missing;
  for (const candidate of candidates(filename)) {
    try {
      const info = await stat(candidate);
      if (!info.isFile()) throw new Error("Expected a file: " + candidate);
      return candidate;
    } catch (error) {
      if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error;
      missing = error;
    }
  }
  throw missing;
}

module.exports = { candidates, resolveDrivePath };
