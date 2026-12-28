const previousPrefix = "fastoj.";

// Run before Zustand takes its first snapshot. A change of origin still
// requires a new login and browser storage stays on the original origin.
export function migrateStorage(storage: Storage) {
  const hasSession = storage.getItem("lightningarena.jwt") !== null
    || storage.getItem("lightningarena.refresh") !== null;
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(previousPrefix)) continue;
    const suffix = key.slice(previousPrefix.length);
    const target = `lightningarena.${suffix}`;
    const isToken = suffix === "jwt" || suffix === "refresh";
    // Never pair credentials from different sessions.
    if (isToken && hasSession) {
      storage.removeItem(key);
      continue;
    }
    const value = storage.getItem(key);
    if (value === null || storage.getItem(target) !== null) continue;
    try {
      storage.setItem(target, value);
      storage.removeItem(key);
    } catch {
      // Keep unsaved work. Failed token copies must not restore a session
      // after logout, even if storage space becomes available later.
      if (isToken) storage.removeItem(key);
    }
  }
}

if (typeof localStorage !== "undefined") migrateStorage(localStorage);
