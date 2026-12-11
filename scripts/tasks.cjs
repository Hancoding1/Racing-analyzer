// 개발 실행, 테스트, 설치파일 빌드에 필요한 명령을 순서대로 실행한다.

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
process.chdir(root);
const mode = process.argv[2] || "dev";
if (!["dev", "build", "test"].includes(mode)) throw Error("Unknown task");
process.env.ELECTRON_CACHE = path.join(root, ".cache/electron");
process.env.electron_config_cache = process.env.ELECTRON_CACHE;
process.env.ELECTRON_BUILDER_CACHE = path.join(root, ".cache/builder");
process.env.npm_config_cache = path.join(root, ".cache/npm");
process.env.PATH = path.dirname(process.execPath) + path.delimiter + process.env.PATH;
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
if (!fs.existsSync(path.join(root, "node_modules/electron/package.json"))) {
  console.log("Installing development tools. Internet is needed on the first run.");
  const npmAvailable = spawnSync("where.exe", ["npm.cmd"], { encoding: "utf8" }).status === 0;
  if (npmAvailable) run("npm.cmd", ["install", "--ignore-scripts"], { shell: true });
  else throw Error("Install Node.js with npm, then run again.");
}
if (!fs.existsSync(path.join(root, "node_modules/electron/dist/electron.exe")))
  run(process.execPath, [path.join(root, "node_modules/electron/install.js")]);
if (mode === "dev")
  run(process.execPath, [path.join(root, "node_modules/electron/cli.js"), ".", "--dev"]);
if (mode === "build")
  run(process.execPath, [
    path.join(root, "node_modules/electron-builder/out/cli/cli.js"),
    "--win",
    "nsis",
    "--x64",
  ]);
if (mode === "test")
  run(process.execPath, [
    "--test",
    ...fs
      .readdirSync(path.join(root, "tests"))
      .filter((n) => n.endsWith(".test.cjs"))
      .map((n) => path.join("tests", n)),
  ]);
