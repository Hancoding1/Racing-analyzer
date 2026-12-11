// 파일별 주행 조건과 차량 셋업을 입력하고 수정하는 창을 만든다.

export function createRunConditions(api) {
  const button = document.createElement("button");
  button.id = "editRunConditions";
  button.textContent = "주행 조건 / 차량 셋업";
  document.getElementById("removeSession").after(button);
  const dialog = document.createElement("dialog");
  dialog.className = "run-conditions";
  dialog.setAttribute("aria-label", "파일별 주행 조건");
  dialog.innerHTML =
    '<div class="conditions-head"><strong>파일별 주행 조건 / 차량 셋업</strong><button class="close">닫기 (Esc)</button></div><p class="conditions-file"></p><p class="conditions-scope">이 LD 파일의 모든 랩에 공통 적용됩니다. 캠버·토우·스프링은 기본적으로 같은 날짜의 값을 따릅니다. 이 파일만 별도 설정을 켜면 독립적으로 수정할 수 있습니다. 나머지 조건은 파일별로 자동 저장됩니다.</p><label class="conditions-override"><input type="checkbox" id="fileChassisOverride">이 파일만 별도 설정 (캠버·토우·스프링)</label><p class="conditions-mode hint"></p><div class="conditions-environment"></div><div class="conditions-units"></div><div class="conditions-table"></div><label class="conditions-notes">셋업 메모<textarea data-field="notes" rows="3" maxlength="4000" placeholder="스프링 제품명, 프리로드, 변경 이유 등"></textarea></label><p class="conditions-state">빈칸은 미기록입니다. 입력 후 자동 저장됩니다.</p>';
  document.body.append(dialog);
  let target = null,
    timer;
  function field(container, labelText, key, type = "number", options = null) {
    const label = document.createElement("label");
    label.append(document.createTextNode(labelText));
    const input = document.createElement(options ? "select" : "input");
    input.dataset.field = key;
    if (options) {
      for (const [value, text] of options) {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = text;
        input.append(o);
      }
    } else {
      input.type = type;
      input.step = "any";
      input.placeholder = "미기록";
      input.setAttribute("aria-label", labelText);
    }
    input.setAttribute("aria-label", labelText);
    label.append(input);
    container.append(label);
    return input;
  }
  const env = dialog.querySelector(".conditions-environment"),
    units = dialog.querySelector(".conditions-units");
  field(env, "대기온도 (°C)", "ambient");
  field(env, "타이어 종류", "tyreType", "text", [
    ["", "미기록"],
    ["slick", "슬릭 타이어"],
    ["wet", "웻 타이어"],
  ]);
  field(env, "타이어 사용 상태", "tyreUsage", "text", [
    ["", "미기록"],
    ["new", "새 타이어"],
    ["used", "사용하던 타이어"],
  ]);
  field(env, "노면 상태", "surface", "text", [
    ["", "미기록"],
    ["dry", "건조"],
    ["damp", "습윤"],
    ["wet", "젖음"],
    ["standing-water", "고인 물"],
    ["other", "기타 · 메모 참조"],
  ]);
  field(units, "공기압 입력 단위", "pressureUnit", "text", [
    ["bar", "bar"],
    ["kPa", "kPa"],
    ["psi", "psi"],
  ]);
  field(units, "스프링 레이트 입력 단위", "springUnit", "text", [
    ["N/mm", "N/mm"],
    ["kgf/mm", "kgf/mm"],
    ["lb/in", "lb/in"],
  ]);
  const table = document.createElement("table");
  table.innerHTML =
    "<thead><tr><th>위치</th><th>냉간 공기압</th><th>열간 공기압</th><th>캠버 (°)</th><th>토우 (mm)</th><th>스프링 셋업</th></tr></thead>";
  const body = document.createElement("tbody");
  for (const wheel of ["FL", "FR", "RL", "RR"]) {
    const row = document.createElement("tr"),
      name = document.createElement("th");
    name.textContent = wheel;
    row.append(name);
    for (const [key, label] of [
      ["cold", "냉간 공기압"],
      ["hot", "열간 공기압"],
      ["camber", "캠버"],
      ["toe", "토우 (mm)"],
      ["spring", "스프링 셋업"],
    ]) {
      const td = document.createElement("td");
      const input = field(
        td,
        wheel + " " + label,
        wheel + "_" + key,
        key === "spring" ? "text" : "number",
      );
      if (key === "spring") {
        input.placeholder = "예: Eibach 90";
        input.maxLength = 200;
      }
      if (key === "cold" || key === "hot") input.min = "0";
      row.append(td);
    }
    body.append(row);
  }
  table.append(body);
  dialog.querySelector(".conditions-table").append(table);
  const help = document.createElement("p");
  help.className = "hint";
  help.textContent =
    "스프링은 영문·숫자로 입력할 수 있습니다 (예: Eibach 90). 캠버는 부호를 포함해 입력하세요. 토우는 각 바퀴의 값(mm)이며, 이 앱에서는 + 토우 인 / − 토우 아웃으로 기록합니다 (좌우 합계가 아닙니다). 단위를 바꾸면 기존 숫자는 자동 환산되지 않습니다.";
  dialog.querySelector(".conditions-units").after(help);
  function update(event) {
    if (!target || !event?.target?.dataset.field) return;
    const conditions = {};
    let invalid = false;
    for (const input of dialog.querySelectorAll("[data-field]")) {
      if (input.type === "number") {
        if (input.validity.badInput || !input.checkValidity()) {
          invalid = true;
          continue;
        }
        conditions[input.dataset.field] = input.value === "" ? null : Number(input.value);
      } else conditions[input.dataset.field] = input.value;
    }
    if (invalid) {
      dialog.querySelector(".conditions-state").textContent =
        "입력값을 확인하세요. 공기압은 0 이상이어야 합니다.";
      return;
    }
    target.analysisSettings = {
      ...(target.analysisSettings || {}),
      conditions,
    };
    api.changed?.(target, event?.target?.dataset.field);
    clearTimeout(timer);
    timer = setTimeout(() => {
      api.save();
      dialog.querySelector(".conditions-state").textContent =
        "입력 반영됨 · 파일 정보 아래 자동 저장 상태를 확인하세요.";
    }, 350);
  }
  dialog.addEventListener("input", update);
  dialog.addEventListener("change", update);
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    api.save();
    target = null;
  });
  function fillFields() {
    const c = target.analysisSettings?.conditions || {};
    dialog.querySelector(".conditions-file").textContent = target.name;
    for (const input of dialog.querySelectorAll("[data-field]"))
      input.value =
        c[input.dataset.field] ??
        (input.dataset.field === "pressureUnit"
          ? "bar"
          : input.dataset.field === "springUnit"
            ? "N/mm"
            : "");
    const override = dialog.querySelector("#fileChassisOverride");
    override.checked = !!target.analysisSettings?.chassisOverride;
    const date = target.name.match(/^(\d{8})/)?.[1];
    override.disabled = !date;
    dialog.querySelector(".conditions-mode").textContent = !date
      ? "날짜를 확인할 수 없어 파일별로 저장합니다."
      : override.checked
        ? "이 파일의 셋업만 변경합니다. 같은 날짜의 기본값이 바뀌어도 유지됩니다."
        : "날짜 기본값을 사용합니다. 여기서 수정하면 같은 날짜의 기본값 사용 파일에도 적용됩니다. 별도 설정을 해제하면 날짜 기본값으로 돌아갑니다.";
  }
  dialog.querySelector("#fileChassisOverride").onchange = (event) => {
    if (!target) return;
    api.overrideChanged?.(target, event.target.checked);
    fillFields();
    api.save();
  };
  function open(session = api.current()) {
    target = session;
    if (!target) return;
    fillFields();
    dialog.querySelector(".conditions-state").textContent =
      "빈칸은 미기록입니다. 입력 후 자동 저장됩니다.";
    dialog.showModal();
  }
  button.onclick = () => open();
  return {
    open,
    refresh() {
      button.disabled = !api.current();
    },
  };
}
