// 소스와 내장 자료를 묶어 브라우저에서 열 수 있는 단일 HTML을 만든다.

const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, ".."),
  src = path.join(root, "src");
const videoManifest = JSON.parse(fs.readFileSync(path.join(src, "video-sync.json"), "utf8"));
fs.writeFileSync(
  path.join(src, "features/video-catalog.js"),
  "// LD 파일 해시별로 연결된 영상 수를 담는다. 영상 동기화 목록에서 생성된다.\n\n" +
  "export const VIDEO_CATALOG = " +
    JSON.stringify(
      Object.fromEntries(
        Object.entries(videoManifest).map(([hash, record]) => [
          hash,
          new Set(record.clips.map((c) => c.path)).size,
        ]),
      ),
      null,
      2,
    ) +
    ";\n",
);
const modules = [
  "config.js",
  "format.js",
  "features/ld-parser.js",
  "features/statistics.js",
  "features/recorded-laps.js",
  "features/laps.js",
  "features/ldx.js",
  "features/chart.js",
  "features/csv-export.js",
  "features/demo.js",
  "features/sections-config.js",
  "features/speed-interpolation.js",
  "features/sections.js",
  "features/track-profiles.js",
  "features/start-alignment.js",
  "features/bundled-map.js",
  "features/track-map.js",
  "features/workspace.js",
  "features/plot-grid.js",
  "features/boundary-samples.js",
  "features/overlay-chart.js",
  "features/xy-chart.js",
  "features/playback.js",
  "features/inspection.js",
  "features/analysis.js",
  "features/session-store.js",
  "features/video-catalog.js",
  "features/video-overlay.js",
  "features/video-comparison.js",
  "features/video-audio.js",
  "features/video-studio.js",
  "features/run-summary.js",
  "features/tyre-view.js",
  "features/course-distance.js",
  "features/tyre-distribution.js",
  "features/file-settings.js",
  "features/run-conditions.js",
  "features/rtk.js",
  "app.js",
];
const code = modules
  .map((name) =>
    fs
      .readFileSync(path.join(src, name), "utf8")
      .replace(/^import\s[\s\S]*?from\s+["'][^"']+["'];?\r?\n/gm, "")
      .replace(/^export \{[^\n]*\} from[^\n]*\r?\n/gm, "")
      .replace(/^export /gm, ""),
  )
  .join("\n");
let html = fs.readFileSync(path.join(src, "index.html"), "utf8");
html = html
  .replace("script-src 'self'", "script-src 'self' 'nonce-ld-local'")
  .replace("style-src 'self'", "style-src 'self' 'nonce-ld-local'");
html = html.replace(
  '<link rel="stylesheet" href="./styles.css" />',
  () =>
    '<style nonce="ld-local">' + fs.readFileSync(path.join(src, "styles.css"), "utf8") + "</style>",
);
html = html.replace(
  '<script type="module" src="./app.js"></script>',
  () =>
    '<script nonce="ld-local">\nconst fmt = formatNumber;\n' +
    code.replace(/<\/script/gi, "<\\/script") +
    "\n</script>",
);
const dest = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, "release/LD-Telemetry-Viewer.html");
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, html);
console.log(dest);
