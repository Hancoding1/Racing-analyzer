// 저장된 주행 조건과 차량 셋업을 비교하기 쉬운 요약으로 보여준다.

export function renderRunConditionsSummary(host, session, label = "현재 타이어 표시 파일") {
  const c = session?.analysisSettings?.conditions || {},
    key = JSON.stringify([
      label,
      session?.id,
      session?.name,
      c,
      session?.analysisSettings?.chassisOverride,
    ]);
  if (host.dataset.signature === key) return;
  host.dataset.signature = key;
  host.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = session ? label + " · " + session.name : "주행 조건 · 파일을 선택하세요";
  host.append(title);
  if (!session) return;
  const mode = document.createElement("p");
  mode.textContent =
    "캠버·토우·스프링 · " +
    (session.analysisSettings?.chassisOverride
      ? "이 파일 별도 설정"
      : /^\d{8}/.test(session.name)
        ? "날짜 기본값"
        : "파일별 설정");
  host.append(mode);
  const value = (v) => (v === null || v === undefined || v === "" ? "—" : String(v));
  const env = document.createElement("p");
  env.textContent = `대기 ${value(c.ambient)} °C · 노면 ${{ dry: "건조", damp: "습윤", wet: "젖음", "standing-water": "고인 물", other: "기타" }[c.surface] || "미기록"}`;
  host.append(env);
  const usage = document.createElement("p");
  usage.textContent =
    "타이어 · " +
    ({ slick: "슬릭 타이어", wet: "웻 타이어" }[c.tyreType] || "종류 미기록") +
    " · " +
    ({ new: "새 타이어", used: "사용하던 타이어" }[c.tyreUsage] || "미기록");
  host.append(usage);
  const table = document.createElement("table");
  table.innerHTML =
    "<thead><tr><th>위치</th><th>냉간 / 열간</th><th>캠버</th><th>토우 (mm)</th><th>스프링</th></tr></thead>";
  const units = document.createElement("caption");
  units.textContent = `공기압 ${c.pressureUnit || "bar"} · 캠버 ° · 토우 mm (토우 +인 / −아웃, 각 바퀴) · 스프링 ${c.springUnit || "N/mm"}`;
  table.prepend(units);
  const body = document.createElement("tbody");
  for (const w of ["FL", "FR", "RL", "RR"]) {
    const row = document.createElement("tr");
    for (const text of [
      w,
      `${value(c[w + "_cold"])} / ${value(c[w + "_hot"])}`,
      value(c[w + "_camber"]),
      value(c[w + "_toe"]),
      value(c[w + "_spring"]),
    ]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
  host.append(table);
  if (c.notes) {
    const notes = document.createElement("p");
    notes.className = "run-summary-notes";
    notes.textContent = c.notes;
    host.append(notes);
  }
}
