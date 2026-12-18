// Checks what the phone sends when a memory is saved. Runs on the server,
// so nothing the phone sends is trusted as-is. (The database's privacy rules
// still decide who may save what.)

export const MAX_PHOTOS = 10; // photos and videos together
export const MAX_VIDEOS = 3;
export const MAX_VIDEO_MS = 61_000; // "up to 1 minute", allowing for rounding
export const MAX_VOICE_MS = 121_000; // "up to 2 minutes"; recording stops at 2:00
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // a minute of 4K is about 400 MB
export const MAX_VOICE_BYTES = 10 * 1024 * 1024; // matches the storage bucket's limit
export const VIDEO_TYPES = { "video/mp4": "mp4", "video/quicktime": "mov" } as const;
export const VOICE_TYPES = { "audio/mp4": "m4a", "audio/webm": "webm" } as const;
export const MAX_NOTE = 10000;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // matches the storage bucket's limit
export const MAX_PREVIEW_BYTES = 1024 * 1024;

// Something added to a memory: a photo, a video or a voice note.
// previewBytes: size of the small timeline preview (photos and videos), or
// null if the phone couldn't make one (a photo then shows itself; a video
// shows a plain ▶ tile).
export type NewPhoto = {
  kind: "photo" | "video" | "voice";
  type: string; // the file's type: image/jpeg, video/mp4, audio/mp4…
  width: number | null;
  height: number | null;
  bytes: number;
  takenAt: string | null;
  previewBytes: number | null;
  durationMs: number | null; // videos and voice notes
};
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

/** A message if a memory would hold too many of something, else null. */
export function countError(kinds: string[]): string | null {
  const n = (k: string) => kinds.filter((x) => x === k).length;
  if (n("photo") + n("video") > MAX_PHOTOS) return `Up to ${MAX_PHOTOS} photos and videos per memory.`;
  if (n("video") > MAX_VIDEOS) return `Up to ${MAX_VIDEOS} videos per memory.`;
  if (n("voice") > 1) return "One voice note per memory.";
  return null;
}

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
  if (childIds.length > 50 || removePhotoIds.length > MAX_PHOTOS + 1) return "Something went wrong. Please try again.";

  const newPhotos: NewPhoto[] = [];
  for (const p of list(r.newPhotos)) {
    const o = (p ?? {}) as Record<string, unknown>;
    // Phones with the app open from before videos existed send photos only.
    const kind = o.kind === undefined || o.kind === "photo" ? "photo" : o.kind === "video" ? "video" : o.kind === "voice" ? "voice" : null;
    if (!kind) return "Something went wrong. Please try again.";
    const what = kind === "photo" ? "photos" : kind === "video" ? "videos" : "voice note";
    const unreadable = kind === "voice" ? "The voice note couldn't be saved." : `One of the ${what} couldn't be read.`;
    const type = kind === "photo" ? "image/jpeg" : typeof o.type === "string" ? o.type : "";
    if (kind === "video" && !(type in VIDEO_TYPES)) return "That kind of video can't be added.";
    if (kind === "voice" && !(type in VOICE_TYPES)) return unreadable;

    const bytes = int(o.bytes, kind === "photo" ? MAX_PHOTO_BYTES : kind === "video" ? MAX_VIDEO_BYTES : MAX_VOICE_BYTES);
    if (!bytes) return kind === "video" ? "That video is too big to upload." : unreadable;
    let width = int(o.width, 20000), height = int(o.height, 20000);
    if (kind === "photo" && (!width || !height)) return unreadable;
    if (kind === "voice" || !width || !height) width = height = null;

    let durationMs: number | null = null;
    if (kind !== "photo") {
      durationMs = int(o.durationMs, kind === "video" ? MAX_VIDEO_MS : MAX_VOICE_MS);
      if (!durationMs) return kind === "video" ? "Videos can be up to 1 minute." : "Voice notes can be up to 2 minutes.";
    }

    const takenAt = kind !== "voice" && typeof o.takenAt === "string" && !Number.isNaN(Date.parse(o.takenAt))
      ? new Date(o.takenAt).toISOString() : null;
    const previewBytes = o.previewBytes == null || kind === "voice" ? null : int(o.previewBytes, MAX_PREVIEW_BYTES);
    if (previewBytes === null && o.previewBytes != null && kind !== "voice") return unreadable;
    newPhotos.push({ kind, type, width, height, bytes, takenAt, previewBytes, durationMs });
  }
  const tooMany = countError(newPhotos.map((p) => p.kind));
  if (tooMany) return tooMany;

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
