// 폴더 분석할 때 화면 멈추지 않게 별도로 실행

const { parentPort, workerData } = require("node:worker_threads");
const { run } = require("./sync-engine.cjs");
run(workerData.root, (p) => parentPort.postMessage({ progress: p }))
  .then((report) => parentPort.postMessage({ report }))
  .catch((error) => parentPort.postMessage({ error: error.message }));
