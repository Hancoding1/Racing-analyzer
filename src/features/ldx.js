export function readLDXGroups(xml, duration) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror"))
    throw Error("LDX XML 형식이 올바르지 않습니다.");
  const groups = [...doc.querySelectorAll("MarkerGroup")].map(
    (group, index) => {
      const values = [...group.querySelectorAll("Marker[Time]")].map((m) => {
        const s = m.getAttribute("Time");
        return s.trim() ? Number(s) / 1000000 : NaN;
      });
      const times = [...new Set(values)].sort((a, b) => a - b);
      const valid =
        times.length >= 2 &&
        times.length <= 10000 &&
        times.every(
          (t) => Number.isFinite(t) && t >= 0 && t <= duration + 1e-7,
        );
      return {
        name:
          group.getAttribute("Name") ||
          group.getAttribute("name") ||
          `마커 그룹 ${index + 1}`,
        times,
        valid,
      };
    },
  );
  if (!groups.length)
    throw Error("MarkerGroup 안의 Time 마커를 찾지 못했습니다.");
  return groups;
}
