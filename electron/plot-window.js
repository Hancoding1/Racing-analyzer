// 분리된거 esc 누르면 꺼지게

const plot = document.getElementById("plot");
let pending = false;
function request(action = "frame") {
  if (pending && action === "frame") return;
  pending = true;
  window.plotView.command({
    action,
    width: plot.clientWidth,
    height: plot.clientHeight,
  });
}
window.plotView.onFrame((p) => {
  pending = false;
  document.getElementById("image").src = p.image;
  document.getElementById("title").textContent = p.title;
  document.getElementById("legend").textContent = p.legend;
  document.title = p.title;
});
document.querySelectorAll("button").forEach((b) => (b.onclick = () => request(b.dataset.action)));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    request("escape");
  }
});
plot.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    request(e.deltaY < 0 ? "in" : "out");
  },
  { passive: false },
);
setInterval(() => request(), 250);
request();
