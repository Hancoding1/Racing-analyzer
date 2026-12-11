// 분리한 타이어 창의 선택값과 재생 상태를 메인 창에 맞춰 갱신한다.

const content = document.getElementById("content");
let previous = "",
  scrubbing = false,
  lastSeekSent = 0;
const seek = document.getElementById("tyreSeek"),
  clock = document.getElementById("tyreClock");
const play = document.getElementById("tyrePlay"),
  rate = document.getElementById("tyreRate");
function syncPlayer(state) {
  if (!state) return;
  play.textContent = state.playing ? "일시정지" : "▶ 재생";
  play.disabled = seek.disabled = !(state.max > 0);
  seek.max = state.max;
  if (!scrubbing) seek.value = state.time;
  clock.textContent = `${Number(seek.value).toFixed(2)} / ${Number(state.max).toFixed(2)} s`;
  if (document.activeElement !== rate) rate.value = state.speed;
}
function seekTime() {
  lastSeekSent = performance.now();
  window.plotView.command({ action: "tyre-select", control: "seek", value: seek.value });
}
seek.addEventListener("pointerdown", () => {
  scrubbing = true;
});
seek.addEventListener("input", () => {
  clock.textContent = `${Number(seek.value).toFixed(2)} / ${Number(seek.max).toFixed(2)} s`;
  if (performance.now() - lastSeekSent >= 60) seekTime();
});
seek.addEventListener("change", () => {
  seekTime();
  scrubbing = false;
});
seek.addEventListener("pointercancel", () => {
  scrubbing = false;
});
window.addEventListener("pointerup", () => {
  scrubbing = false;
});
seek.addEventListener("blur", () => {
  scrubbing = false;
});
rate.onchange = () => {
  window.plotView.command({ action: "tyre-select", control: "speed", value: rate.value });
  rate.blur();
};
document.getElementById("tyreStop").onclick = () =>
  window.plotView.command({ action: "tyre-select", control: "stop", value: "" });
function editing() {
  return (
    content.contains(document.activeElement) &&
    document.activeElement.matches(
      "select[data-tyre-control],input[type=number][data-tyre-control]",
    )
  );
}
window.plotView.onFrame((p) => {
  syncPlayer(p.playback);
  if (editing() || typeof p.html !== "string" || p.html === previous) return;
  previous = p.html;
  const top = content.scrollTop,
    left = content.scrollLeft;
  content.innerHTML = p.html;
  content.scrollTop = top;
  content.scrollLeft = left;
  for (const node of content.querySelectorAll("[data-validation-message]")) {
    node.setCustomValidity(node.dataset.validationMessage);
    node.title = node.dataset.validationMessage;
  }
});
function send(control, shiftKey = false) {
  window.plotView.command({
    action: "tyre-select",
    control: control.dataset.tyreControl,
    value: control.dataset.lapKey || control.value || "",
    checked: control.checked === true,
    shiftKey,
    file: content.querySelector(".tyre-distribution .files")?.value || "",
  });
  previous = "";
  control.blur();
}
content.addEventListener("change", (e) => {
  const control = e.target.closest("[data-tyre-control]");
  if (control) send(control);
});
content.addEventListener("click", (e) => {
  const control = e.target.closest("button[data-tyre-control]");
  if (control) send(control, e.shiftKey);
});
content.addEventListener("input", (e) => {
  if (e.target.type === "number") e.target.setCustomValidity("");
});
content.addEventListener("focusout", () => window.plotView.command({ action: "frame" }));
document
  .querySelectorAll("button[data-action]")
  .forEach((b) => (b.onclick = () => window.plotView.command({ action: b.dataset.action })));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.plotView.command({ action: "escape" });
});
setInterval(() => {
  if (!editing()) window.plotView.command({ action: "frame" });
}, 250);
window.plotView.command({ action: "frame" });
