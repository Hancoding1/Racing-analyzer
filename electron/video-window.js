// 분리한 영상 창의 랩 선택, 재생, 음량 조작을 메인 창과 연동한다.

const by = (id) => document.getElementById(id),
  send = (control, value) =>
    window.plotView.command({ action: "video-control", control, value: String(value) });
let scrubbing = false,
  state = null,
  lastOptions = "",
  pending = false;
for (const id of ["current", "compare", "sync", "speed"])
  by(id).onchange = () => {
    send(id, by(id).value);
    by(id).blur();
  };
by("stop").onclick = () => send("stop", "");
by("seek").onpointerdown = () => (scrubbing = true);
let lastSeek = 0;
by("seek").oninput = () => {
  by("clock").textContent = Number(by("seek").value).toFixed(2) + " s";
  if (performance.now() - lastSeek > 70) {
    lastSeek = performance.now();
    send("seek", by("seek").value);
  }
};
by("seek").onchange = () => {
  send("seek", by("seek").value);
  scrubbing = false;
};
window.addEventListener("pointerup", () => (scrubbing = false));
by("seek").onpointercancel = () => (scrubbing = false);
by("sound").onclick = () => by("audio").showModal();
by("closeAudio").onclick = () => by("audio").close();
for (let i = 0; i < 2; i++) {
  by("volume" + i).oninput = () => {
    by("volumeText" + i).textContent = by("volume" + i).value + "%";
    send("volume" + i, by("volume" + i).value);
  };
  by("mute" + i).onchange = () => send("mute" + i, by("mute" + i).checked);
}
document
  .querySelectorAll("[data-action]")
  .forEach((b) => (b.onclick = () => window.plotView.command({ action: b.dataset.action })));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (by("audio").open) {
      e.preventDefault();
      by("audio").close();
    } else window.plotView.command({ action: "escape" });
  }
});
function renderPane(p, i) {
  const v = by("video" + i),
    host = by("hud" + i);
  if (v.getAttribute("src") !== p.src) {
    if (p.src) v.src = p.src;
    else {
      v.removeAttribute("src");
      v.load();
    }
  }
  v.style.visibility = p.visible ? "visible" : "hidden";
  if (v.readyState >= 1 && Number.isFinite(p.time)) {
    const error = p.time - v.currentTime;
    if (Math.abs(error) > (p.playing ? 0.6 : 0.015) && !v.seeking) v.currentTime = p.time;
    const rate = Math.max(
      0.1,
      Math.min(8, (p.rate || 1) + (p.playing ? Math.max(-0.4, Math.min(0.4, error)) : 0)),
    );
    if (Math.abs(v.playbackRate - rate) > 0.025) v.playbackRate = rate;
    if (p.playing && p.visible) {
      if (v.paused)
        v.play().catch(() => {
          by("message" + i).textContent = "영상 재생 실패 · 코덱/경로 확인";
        });
    } else v.pause();
  }
  // Main window owns audio so the two mirrored players do not double the sound.
  v.muted = true;
  if (host.dataset.lastHud !== p.hud) {
    host.innerHTML = p.hud;
    host.dataset.lastHud = p.hud;
  }
  host.style.width = p.width + "px";
  host.style.height = p.height + "px";
  const wrap = host.parentElement;
  const scale = Math.min(
    p.width ? wrap.clientWidth / p.width : 1,
    p.height ? wrap.clientHeight / p.height : 1,
  );
  host.style.transform = `scale(${scale})`;
  host.style.left = (wrap.clientWidth - p.width * scale) / 2 + "px";
  host.style.top = (wrap.clientHeight - p.height * scale) / 2 + "px";
  host.style.visibility = p.hudVisible ? "visible" : "hidden";
  by("clock" + i).textContent = p.clock;
  by(i ? "compare" : "current").style.color = p.color;
  by("message" + i).textContent = i
    ? state.video.message
    : !p.visible
      ? "연결된 영상 없음 · LD 유지"
      : "";
}
window.plotView.onFrame((p) => {
  pending = false;
  if (!p.video) return;
  state = p;
  const sig = JSON.stringify(p.video.options);
  if (sig !== lastOptions) {
    lastOptions = sig;
    for (const id of ["current", "compare"]) {
      by(id).replaceChildren(
        ...p.video.options.map((o) => {
          const el = document.createElement("option");
          el.value = o.value;
          el.textContent = o.label;
          return el;
        }),
      );
    }
  }
  for (const id of ["current", "compare", "sync"])
    if (document.activeElement !== by(id)) by(id).value = p.video[id];
  const playback = p.playback;
  by("play").textContent = playback.playing ? "일시정지" : "▶ 재생";
  by("play").disabled = by("seek").disabled = !(playback.max > 0);
  by("seek").max = playback.max;
  if (!scrubbing) by("seek").value = playback.time;
  by("clock").textContent =
    `${Number(by("seek").value).toFixed(2)} / ${Number(playback.max).toFixed(2)} s`;
  if (document.activeElement !== by("speed")) by("speed").value = playback.speed;
  p.video.audio.forEach((a, i) => {
    if (document.activeElement !== by("volume" + i))
      by("volume" + i).value = Math.round(a.volume * 100);
    by("mute" + i).checked = a.muted;
    by("volumeText" + i).textContent = Math.round(a.volume * 100) + "%";
  });
  p.video.panes.forEach(renderPane);
});
for (let i = 0; i < 2; i++) {
  by("video" + i).onloadedmetadata = () => {
    if (state) renderPane(state.video.panes[i], i);
  };
  by("video" + i).onerror = () =>
    (by("message" + i).textContent = "영상을 읽을 수 없습니다. 파일 경로·코덱을 확인하세요.");
}
setInterval(() => {
  if (!pending) {
    pending = true;
    window.plotView.command({ action: "frame" });
  }
}, 150);
window.plotView.command({ action: "frame" });
