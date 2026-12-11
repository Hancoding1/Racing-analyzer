// 파일별 분석 설정을 저장하고, LD 내용의 해시로 같은 파일인지 확인한다.

export async function fileSettingStore(action, key, value) {
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open("ld-file-analysis", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("settings");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  try {
    return await new Promise((ok, no) => {
      const tx = db.transaction("settings", action === "save" ? "readwrite" : "readonly"),
        store = tx.objectStore("settings"),
        r = action === "save" ? store.put(value, key) : store.get(key);
      tx.oncomplete = () => ok(r.result);
      tx.onerror = () => no(tx.error);
      tx.onabort = () => no(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function ldFingerprint(buffer) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buffer))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
