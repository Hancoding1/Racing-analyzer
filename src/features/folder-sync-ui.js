// 폴더 선택창, 싱크 진행상황과 결과 표시

export function installFolderSyncUI({ importFiles, refresh }) {
  const button = document.getElementById("folderSync");
  if (!window.ldFolderSync) {
    button.disabled = true;
    button.title = "설치 버전에서 사용할 수 있습니다.";
    return;
  }
  const dialog = document.createElement("dialog");
  dialog.className = "folder-sync-dialog";
  dialog.innerHTML = `<div class="sync-heading"><h2>폴더 자동 동기화</h2><button data-close aria-label="닫기">×</button></div>
    <p>같은 날짜의 LD·영상·RTK CSV를 하나의 폴더 안에 넣으세요. 하위 폴더도 검색합니다. 원본 영상 파일명과 이어지는 분할 파일을 유지하세요.</p>
    <pre>20260821/\n  LD/     주행1.ld, 주행2.ld\n  video/  GOPR….MP4 또는 DJI_….MP4\n  gps/    drive_2026-08-21.csv</pre>
    <div class="sync-controls"><button data-choose>폴더 선택 / 변경</button><span data-path>선택된 폴더 없음</span></div>
    <p>GPS 시간·위치 또는 센서 패턴을 검증해 연결합니다. 판단이 어려운 영상은 ‘확인 필요’로 남깁니다. 파일명 순서만으로 싱크를 확정하지 않습니다.</p>
    <p>결과는 LD 옆의 <b>.sync.json</b>에 자동 저장됩니다. 분석 자료는 .racing-sync 폴더에 저장됩니다. 폴더를 옮길 때 이 파일들도 함께 옮겨주세요. 기존 셋업과 원본 데이터는 변경하지 않습니다.</p>
    <div class="sync-controls"><button data-run class="primary">자동 동기화 시작</button><button data-cancel disabled>중지</button><button data-import disabled>LD 목록에 추가 / 연결 갱신</button></div>
    <p data-progress role="status">날짜별 폴더를 선택하면 가장 빠르게 처리할 수 있습니다.</p>
    <div class="sync-results"><table><thead><tr><th>파일</th><th>결과</th><th>영상 / RTK</th></tr></thead><tbody></tbody></table></div>`;
  document.body.append(dialog);
  const by = (s) => dialog.querySelector(s),
    message = (s) => (by("[data-progress]").textContent = s);
  let report = null,
    running = false;
  const busy = (value) => {
    running = value;
    by("[data-run]").disabled = value;
    by("[data-choose]").disabled = value;
    by("[data-cancel]").disabled = !value;
    by("[data-import]").disabled = value || !report?.records.some((r) => r.hash);
  };
  button.onclick = async () => {
    dialog.showModal();
    try {
      const state = await window.ldFolderSync.state();
      by("[data-path]").textContent = state.folder || "선택된 폴더 없음";
    } catch (e) {
      message(e.message);
    }
  };
  by("[data-close]").onclick = () => dialog.close();
  by("[data-choose]").onclick = async () => {
    try {
      const folder = await window.ldFolderSync.choose();
      if (folder) by("[data-path]").textContent = folder;
    } catch (e) {
      message(e.message);
    }
  };
  window.ldFolderSync.progress((p) => {
    message(p.message);
    button.textContent = p.done ? "폴더 자동 동기화" : "동기화 진행 중…";
  });
  by("[data-cancel]").onclick = () => window.ldFolderSync.cancel();
  by("[data-run]").onclick = async () => {
    busy(true);
    message("폴더를 확인하고 있습니다…");
    try {
      report = await window.ldFolderSync.run();
      const body = by("tbody");
      body.replaceChildren();
      const labels = {
        matched: "연결 완료",
        "review-needed": "확인 필요",
        "no-video": "영상 없음",
        error: "오류",
        unsupported: "지원 메타데이터 없음",
        read: "형식 확인",
      };
      for (const item of [...report.records, ...report.files]) {
        const tr = document.createElement("tr");
        for (const text of [
          item.path.split(/[\\/]/).pop(),
          labels[item.status] || item.status,
          item.reason ||
            ("hash" in item
              ? `영상 ${item.clips || 0}구간 · RTK ${item.rtk ? "연결" : "미연결"}`
              : item.type),
        ]) {
          const td = document.createElement("td");
          td.textContent = text;
          tr.append(td);
        }
        body.append(tr);
      }
      message(
        `결과 저장 완료 · LD ${report.records.length}개 · 연결 ${report.records.filter((r) => r.status === "matched").length}개. 아래 결과를 확인하고 LD 목록에 추가하세요.`,
      );
      await refresh();
    } catch (e) {
      message(e.message);
    } finally {
      busy(false);
      button.textContent = "폴더 자동 동기화";
    }
  };
  by("[data-import]").onclick = async () => {
    busy(true);
    try {
      await importFiles(report.records.filter((r) => r.hash));
      message("LD 목록 연결 완료. 랩을 선택해 영상·RTK를 확인하세요.");
      await refresh();
    } catch (e) {
      message(e.message);
    } finally {
      busy(false);
    }
  };
}
