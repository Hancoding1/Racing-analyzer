// Drag the grip to an insertion point. No overlapping/free-position windows.
export function attachWorkspace(container, onSelect, onResize, onInsert) {
  let z = 1;
  const select = (panel) => {
    panel.style.zIndex = ++z;
    for (const p of container.querySelectorAll(".graph-window"))
      p.classList.toggle("active-window", p === panel);
    onSelect(panel.dataset.id);
  };
  function attach(panel, geometry) {
    Object.assign(panel.style, {
      left: geometry.x + "px",
      top: geometry.y + "px",
      width: geometry.w + "px",
      height: geometry.h + "px",
    });
    panel.addEventListener("pointerdown", () => select(panel));
    const handle = panel.querySelector(".drag-handle");
    handle.addEventListener("pointerdown", (event) => {
      if (
        event.button !== 0 ||
        panel.classList.contains("is-maximized") ||
        event.target.closest("button,input,select")
      )
        return;
      event.preventDefault();
      select(panel);
      handle.setPointerCapture(event.pointerId);
      let destination = null,
        dragging = false;
      const marker = document.createElement("div");
      marker.className = "dock-indicator";
      marker.hidden = true;
      container.append(marker);
      const move = (e) => {
        if (
          !dragging &&
          Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5
        )
          return;
        dragging = true;
        panel.classList.add("is-dragging");
        const bounds = container.getBoundingClientRect();
        if (
          e.clientX < bounds.left ||
          e.clientX > bounds.right ||
          e.clientY < bounds.top ||
          e.clientY > bounds.bottom
        ) {
          destination = null;
          marker.hidden = true;
          return;
        }
        const row = e.clientY < bounds.top + bounds.height / 2 ? 0 : 1;
        const peers = [...container.querySelectorAll(".graph-window")]
          .filter(
            (p) => p !== panel && !p.hidden && Number(p.dataset.row) === row,
          )
          .sort((a, b) => a.offsetLeft - b.offsetLeft);
        const before = peers.find(
          (p) => e.clientX < p.getBoundingClientRect().left + p.offsetWidth / 2,
        );
        const after = before ? null : peers.at(-1);
        destination = {
          row,
          before: before?.dataset.id,
          after: after?.dataset.id,
        };
        marker.hidden = false;
        Object.assign(marker.style, {
          left:
            (before
              ? before.offsetLeft - 3
              : after
                ? after.offsetLeft + after.offsetWidth + 1
                : 6) + "px",
          top: row * (bounds.height / 2) + 6 + "px",
          height: bounds.height / 2 - 12 + "px",
        });
      };
      const finish = (e) => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", finish);
        handle.removeEventListener("pointercancel", finish);
        handle.removeEventListener("lostpointercapture", finish);
        marker.remove();
        panel.classList.remove("is-dragging");
        if (handle.hasPointerCapture(event.pointerId))
          handle.releasePointerCapture(event.pointerId);
        if (e.type === "pointerup" && dragging && destination)
          onInsert(panel.dataset.id, destination);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", finish);
      handle.addEventListener("pointercancel", finish);
      handle.addEventListener("lostpointercapture", finish);
    });
  }
  return {
    attach,
    select,
    measure: () => {},
    positions: () =>
      [...container.querySelectorAll(".graph-window")].map((p) => ({
        x: p.offsetLeft,
        y: p.offsetTop,
        w: p.offsetWidth,
        h: p.offsetHeight,
      })),
  };
}
