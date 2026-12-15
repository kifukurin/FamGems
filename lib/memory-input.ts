// Checks what the phone sends when a memory is saved. Runs on the server,
// so nothing the phone sends is trusted as-is. (The database's privacy rules
// still decide who may save what.)

export const MAX_PHOTOS = 10;
export const MAX_NOTE = 10000;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // matches the storage bucket's limit
export const MAX_PREVIEW_BYTES = 1024 * 1024;

// previewBytes: size of the small timeline preview, or null if the phone
// couldn't make one (the timeline then shows the photo itself).
export type NewPhoto = { width: number; height: number; bytes: number; takenAt: string | null; previewBytes: number | null };
export type MemoryInput = {
  id?: string; // missing when posting a new memory
  date: string;
  note: string;
  visibility: "private" | "family";
  childIds: string[];
  removePhotoIds: string[];
  newPhotos: NewPhoto[];
  // Where it happened: a place to save, null to remove it, missing = no change.
  location?: { lat: number; lng: number } | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

const int = (v: unknown, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v <= max ? v : null;

/** Returns cleaned input, or a message to show the person. */
export function checkMemoryInput(raw: unknown, thisYear: number): MemoryInput | string {
  if (!raw || typeof raw !== "object") return "Something went wrong. Please try again.";
  const r = raw as Record<string, unknown>;

  const id = r.id === undefined ? undefined : isUuid(r.id) ? r.id : null;
  if (id === null) return "That memory couldn't be found.";

  const date = typeof r.date === "string" ? r.date : "";
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const parsed = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!m || !parsed || parsed.getUTCDate() !== +m[3] || parsed.getUTCMonth() !== +m[2] - 1) {
    return "Please choose a date.";
  }
  if (+m[1] < 1900 || +m[1] > thisYear + 1) return "Please check the date.";

  const note = typeof r.note === "string" ? r.note.trim() : "";
  if (note.length > MAX_NOTE) return "That note is too long.";

  const visibility = r.visibility === "family" ? "family" : r.visibility === "private" ? "private" : null;
  if (!visibility) return "Please choose who can see this.";

  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const childIds = list(r.childIds);
  const removePhotoIds = list(r.removePhotoIds);
  if (!childIds.every(isUuid) || !removePhotoIds.every(isUuid)) return "Something went wrong. Please try again.";
  if (childIds.length > 50 || removePhotoIds.length > MAX_PHOTOS) return "Something went wrong. Please try again.";

  const newPhotos: NewPhoto[] = [];
  for (const p of list(r.newPhotos)) {
    const o = (p ?? {}) as Record<string, unknown>;
    const width = int(o.width, 20000), height = int(o.height, 20000), bytes = int(o.bytes, MAX_PHOTO_BYTES);
    if (!width || !height || !bytes) return "One of the photos couldn't be read.";
    const takenAt = typeof o.takenAt === "string" && !Number.isNaN(Date.parse(o.takenAt))
      ? new Date(o.takenAt).toISOString() : null;
    const previewBytes = o.previewBytes == null ? null : int(o.previewBytes, MAX_PREVIEW_BYTES);
    if (previewBytes === null && o.previewBytes != null) return "One of the photos couldn't be read.";
    newPhotos.push({ width, height, bytes, takenAt, previewBytes });
  }
  if (newPhotos.length > MAX_PHOTOS) return `Up to ${MAX_PHOTOS} photos per memory.`;

  let location: MemoryInput["location"];
  if (r.location === null) location = null;
  else if (r.location !== undefined) {
    const l = r.location as Record<string, unknown>;
    const lat = l?.lat, lng = l?.lng;
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)
        || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return "That location couldn't be read.";
    }
    location = { lat, lng };
  }

  return {
    ...(id ? { id } : {}),
    ...(location !== undefined ? { location } : {}),
    date, note, visibility,
    childIds: [...new Set(childIds as string[])],
    removePhotoIds: [...new Set(removePhotoIds as string[])],
    newPhotos,
  };
}
