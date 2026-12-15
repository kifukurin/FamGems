// Decides what the nightly photo backup does. Pure logic, so it can be tested
// without any storage. Paths inside the backup bucket:
//
//   photos/<path>                    a copy of every photo file the app has now
//   deleted/<YYYY-MM-DD>/<path>      photo files deleted from the app that day
//   daily/<YYYY-MM-DD>/...           that night's database export
//   pre-release/<time>-<commit>...   database export taken before each release
//
// Deleted photos and nightly exports are kept 30 days; pre-release exports 90.

export const KEEP_DAYS = 30;
export const KEEP_PRE_RELEASE_DAYS = 90;

// If more than this share of the backed-up photos looks deleted in one night,
// something is wrong (e.g. the wrong project), so the job stops and alerts.
export const MAX_DELETED_SHARE = 0.2;
export const MAX_DELETED_ALWAYS_OK = 10;

export type PhotoPlan = {
  copy: string[];   // in the app, not yet backed up
  retire: string[]; // backed up, but no longer in the app
};

export function planPhotos(appFiles: Iterable<string>, backedUp: Iterable<string>): PhotoPlan {
  const app = new Set(appFiles);
  const backup = new Set(backedUp);
  return {
    copy: [...app].filter((f) => !backup.has(f)).sort(),
    retire: [...backup].filter((f) => !app.has(f)).sort(),
  };
}

// True when a night's deletions are too many to trust.
export function tooManyDeleted(retire: number, backedUp: number): boolean {
  return retire > MAX_DELETED_ALWAYS_OK && retire > backedUp * MAX_DELETED_SHARE;
}

const DAY = /^(\d{4}-\d{2}-\d{2})/;

function daysBetween(fromDay: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);
}

// Backup files old enough to remove. Keys that don't match the expected
// layout are never removed.
export function expiredKeys(keys: Iterable<string>, today: string): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const [top, rest] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)];
    const day = DAY.exec(rest)?.[1];
    if (!day || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) continue;
    const age = daysBetween(day, today);
    if ((top === "deleted" || top === "daily") && age > KEEP_DAYS) out.push(key);
    if (top === "pre-release" && age > KEEP_PRE_RELEASE_DAYS) out.push(key);
  }
  return out.sort();
}

// Photo paths are <family id>/<memory id>/<file>. Anything else (e.g. a path
// trying to climb out with "..") is never copied.
export function isSafePhotoPath(path: string): boolean {
  return /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(path) && !path.includes("..");
}
