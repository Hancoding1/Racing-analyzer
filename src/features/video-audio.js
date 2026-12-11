// 기준 영상과 비교 영상의 음량 및 음소거 설정을 관리한다.

export function createVideoAudio() {
  const by = (id) => document.getElementById(id),
    dialog = by("videoAudioDialog");
  const videos = [by("telemetryVideo"), by("compareTelemetryVideo")];
  let settings = [
    { volume: 1, muted: false },
    { volume: 1, muted: true },
  ];
  try {
    const saved = JSON.parse(localStorage.getItem("ld-video-audio-v1"));
    if (Array.isArray(saved) && saved.length === 2) settings = saved;
  } catch {}
  function apply(value) {
    if (Array.isArray(value) && value.length === 2) settings = value;
    settings = settings.map((s, i) => ({
      volume: Number.isFinite(s.volume) ? Math.max(0, Math.min(1, s.volume)) : 1,
      muted: s.muted === true,
    }));
    for (const [i, v] of videos.entries()) {
      v.volume = settings[i].volume;
      v.muted = settings[i].muted;
    }
    update();
  }
  function update() {
    settings = videos.map((v) => ({ volume: v.volume, muted: v.muted }));
    settings.forEach((s, i) => {
      by("videoVolume" + i).value = Math.round(s.volume * 100);
      by("videoVolumeValue" + i).textContent = Math.round(s.volume * 100) + "%";
      by("videoMute" + i).checked = s.muted;
    });
    try {
      localStorage.setItem("ld-video-audio-v1", JSON.stringify(settings));
    } catch {}
  }
  videos.forEach((v, i) => {
    v.addEventListener("volumechange", update);
    by("videoVolume" + i).oninput = (e) => {
      v.volume = Number(e.target.value) / 100;
      update();
    };
    by("videoMute" + i).onchange = (e) => {
      v.muted = e.target.checked;
      update();
    };
  });
  by("videoAudioOpen").onclick = () => {
    update();
    dialog.showModal();
  };
  by("videoAudioClose").onclick = () => dialog.close();
  apply(settings);
  return {
    snapshot: () => videos.map((v) => ({ volume: v.volume, muted: v.muted })),
    restore: apply,
  };
}
