export async function buildChannelCSV(channel) {
  const quote = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const safe = (s) => (/^[=+\-@\t\r]/.test(s) ? "'" + s : s);
  const chunks = [
    "\ufeffsample,time_s," +
      quote(
        safe(channel.name + (channel.unit ? " [" + channel.unit + "]" : "")),
      ) +
      ",raw_value\r\n",
  ];
  for (let start = 0; start < channel.count; start += 50000) {
    let lines = "";
    for (let i = start; i < Math.min(start + 50000, channel.count); i++)
      lines += `${i},${channel.hz ? i / channel.hz : ""},${channel.value(i)},${channel.raw(i)}\r\n`;
    chunks.push(lines);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return new Blob(chunks, { type: "text/csv;charset=utf-8" });
}
export function downloadCSV(blob, fileName, channelName) {
  const url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download =
    fileName.replace(/\.ld$/i, "") +
    "_" +
    channelName.replace(/[<>:"/\\|?*]/g, "_") +
    ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function buildRangeCSV(channel, origin = 0) {
  const name = channel.name + (channel.unit ? " [" + channel.unit + "]" : "");
  const safe = /^[=+\-@\t\r]/.test(name) ? "'" + name : name;
  const header = '"' + safe.replace(/"/g, '""') + '"';
  const chunks = [
    "\ufeffsample,session_time_s,scope_time_s," + header + ",raw_value\r\n",
  ];
  for (let start = 0; start < channel.count; start += 50000) {
    let lines = "";
    for (let i = start; i < Math.min(start + 50000, channel.count); i++) {
      const sample = (channel.offset || 0) + i,
        time = channel.hz ? sample / channel.hz : null;
      lines += `${sample},${time ?? ""},${time === null ? "" : time - origin},${channel.value(i)},${channel.raw(i)}\r\n`;
    }
    chunks.push(lines);
    await new Promise((r) => setTimeout(r, 0));
  }
  return new Blob(chunks, { type: "text/csv;charset=utf-8" });
}
