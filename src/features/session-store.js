// Atomic, local-only workspace persistence, including original LD bytes.
export async function workspaceStore(action, value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("ld-telemetry-workspace", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("snapshots");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        "snapshots",
        action === "save" ? "readwrite" : "readonly",
      );
      const store = tx.objectStore("snapshots"),
        request =
          action === "save" ? store.put(value, "latest") : store.get("latest");
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(tx.error || new Error("저장이 취소되었습니다."));
    });
  } finally {
    db.close();
  }
}
