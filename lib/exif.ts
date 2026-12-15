// Reads the hidden "EXIF" details inside a JPEG photo: when it was taken, and
// whether it carries a GPS location. Works on the phone and in tests.
//
// The app uses this twice:
//   1. Before resizing, to fill in the memory's date (and place) from the photo.
//   2. After resizing, as a safety check that no hidden details are left in
//      the file about to be uploaded (see stripMetadata below).
//
// It never throws: a damaged or unusual file just gives "nothing found".

export type PhotoInfo = {
  hasExif: boolean; // any EXIF block at all
  hasGps: boolean; // a GPS (location) section
  gps?: { lat: number; lng: number }; // where it was taken, if readable
  taken?: {
    date: string; // "YYYY-MM-DD", the camera's local date
    time: string; // "HH:MM:SS", the camera's local time
    offset?: string; // "+08:00", if the camera recorded its time zone
  };
};

// Bytes per value for each TIFF value type.
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };

const TAG_DATETIME = 0x0132;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;

export function readPhotoInfo(bytes: Uint8Array): PhotoInfo {
  const none: PhotoInfo = { hasExif: false, hasGps: false };
  try {
    const tiff = findExifTiff(bytes);
    if (tiff === null) return none;
    return { hasExif: true, ...readTiff(bytes, tiff) };
  } catch {
    return none;
  }
}

// Walks the JPEG's sections to the EXIF one. Returns where its TIFF data starts.
function findExifTiff(b: Uint8Array): number | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    const marker = b[p + 1];
    if (marker === 0xff) { p++; continue; } // padding
    if (marker === 0xda || marker === 0xd9) return null; // image data starts: no more headers
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2) return null;
    const start = p + 4;
    if (marker === 0xe1 && len >= 8 && isExifHeader(b, start)) return start + 6;
    p += 2 + len;
  }
  return null;
}

function isExifHeader(b: Uint8Array, i: number): boolean {
  // "Exif\0\0"
  return b[i] === 0x45 && b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66 && b[i + 4] === 0 && b[i + 5] === 0;
}

function readTiff(b: Uint8Array, t: number): Omit<PhotoInfo, "hasExif"> {
  const order = String.fromCharCode(b[t], b[t + 1]);
  if (order !== "II" && order !== "MM") return { hasGps: false };
  const le = order === "II";
  const u16 = (i: number) => {
    if (i < 0 || i + 2 > b.length) throw new RangeError();
    return le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1];
  };
  const u32 = (i: number) => {
    if (i < 0 || i + 4 > b.length) throw new RangeError();
    return le
      ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0
      : ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  };
  if (u16(t + 2) !== 42) return { hasGps: false };

  // One "directory" of tags: returns tag number → where its value is.
  const readDir = (offset: number) => {
    const tags = new Map<number, { type: number; count: number; at: number }>();
    const dir = t + offset;
    const n = u16(dir);
    if (n > 500) throw new RangeError();
    for (let k = 0; k < n; k++) {
      const e = dir + 2 + k * 12;
      const type = u16(e + 2);
      const count = u32(e + 4);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      tags.set(u16(e), { type, count, at: size <= 4 ? e + 8 : t + u32(e + 8) });
    }
    return tags;
  };
  const ascii = (tag?: { type: number; count: number; at: number }) => {
    if (!tag || tag.type !== 2 || tag.count > 64) return undefined;
    let s = "";
    for (let k = 0; k < tag.count; k++) {
      if (tag.at + k >= b.length) return undefined;
      const c = b[tag.at + k];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const pointer = (tag?: { type: number; at: number }) => (tag && (tag.type === 4 || tag.type === 13) ? u32(tag.at) : null);

  const ifd0 = readDir(u32(t + 4));
  let hasGps = false;
  let gps: PhotoInfo["gps"];
  const gpsAt = pointer(ifd0.get(TAG_GPS_IFD));
  if (gpsAt !== null) {
    try {
      const g = readDir(gpsAt);
      hasGps = g.size > 0;
      // Degrees, minutes, seconds (3 fractions), plus N/S or E/W.
      const dms = (tag?: { type: number; count: number; at: number }) => {
        if (!tag || tag.type !== 5 || tag.count !== 3) return null;
        const part = (k: number) => {
          const den = u32(tag.at + k * 8 + 4);
          return den === 0 ? NaN : u32(tag.at + k * 8) / den;
        };
        const v = part(0) + part(1) / 60 + part(2) / 3600;
        return Number.isFinite(v) ? v : null;
      };
      const lat = dms(g.get(2)), lng = dms(g.get(4));
      const latRef = ascii(g.get(1)), lngRef = ascii(g.get(3));
      if (lat !== null && lng !== null && lat <= 90 && lng <= 180) {
        const round = (v: number) => Math.round(v * 1e6) / 1e6; // about 10 cm
        gps = { lat: round(latRef === "S" ? -lat : lat), lng: round(lngRef === "W" ? -lng : lng) };
      }
    } catch {
      hasGps = true; // a GPS section we can't read still counts as location data
    }
  }

  let original: string | undefined;
  let offset: string | undefined;
  const exifAt = pointer(ifd0.get(TAG_EXIF_IFD));
  if (exifAt !== null) {
    try {
      const exif = readDir(exifAt);
      original = ascii(exif.get(TAG_DATETIME_ORIGINAL)) ?? ascii(exif.get(TAG_DATETIME_DIGITIZED));
      offset = ascii(exif.get(TAG_OFFSET_TIME_ORIGINAL));
    } catch {
      // ignore a damaged EXIF section; we may still have IFD0's date
    }
  }
  const taken = parseExifDate(original ?? ascii(ifd0.get(TAG_DATETIME)), offset);
  return { hasGps, ...(gps ? { gps } : {}), ...(taken ? { taken } : {}) };
}

// "2024:03:09 14:05:33" → { date: "2024-03-09", time: "14:05:33" }
export function parseExifDate(s?: string, offset?: string): PhotoInfo["taken"] | undefined {
  const m = s?.trim().match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return undefined;
  const [, y, mo, d, h, mi, se] = m;
  const year = Number(y), month = Number(mo), day = Number(d);
  if (year < 1900 || month < 1 || month > 12 || day < 1) return undefined;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth || Number(h) > 23 || Number(mi) > 59 || Number(se) > 60) return undefined;
  const taken: NonNullable<PhotoInfo["taken"]> = { date: `${y}-${mo}-${d}`, time: `${h}:${mi}:${se}` };
  const o = offset?.trim().match(/^([+-])(\d{2}):(\d{2})$/);
  if (o && Number(o[2]) <= 14 && Number(o[3]) < 60) taken.offset = `${o[1]}${o[2]}:${o[3]}`;
  return taken;
}

// The exact moment, when the camera recorded its time zone; otherwise null
// (we then keep only the date, which is what the timeline needs).
export function takenAtIso(taken?: PhotoInfo["taken"]): string | null {
  if (!taken?.offset) return null;
  const iso = `${taken.date}T${taken.time}${taken.offset}`;
  return Number.isNaN(Date.parse(iso)) ? null : new Date(iso).toISOString();
}

/**
 * Removes every hidden-details section from a JPEG: EXIF and XMP (APP1),
 * camera-maker sections (APP3–APP15, e.g. IPTC captions in APP13) and
 * comments. Keeps only what's needed to show the picture correctly: the
 * JFIF header (APP0), the colour profile (APP2 "ICC_PROFILE") and the image.
 *
 * Needed because some browsers (iPhone Safari) add a small EXIF section of
 * their own when saving the redrawn photo. Returns null if the file doesn't
 * look like a JPEG, so the caller can refuse it.
 */
export function stripMetadata(b: Uint8Array): Uint8Array | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    const marker = b[p + 1];
    if (marker === 0xff) { p++; continue; }
    if (marker === 0xda) { keep.push(b.subarray(p)); break; } // image data: keep the rest as is
    if (marker === 0xd9) return null;
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2 || p + 2 + len > b.length) return null;
    const seg = b.subarray(p, p + 2 + len);
    const isIcc = marker === 0xe2 && String.fromCharCode(...seg.subarray(4, 15)) === "ICC_PROFILE";
    const drop = marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && !isIcc);
    if (!drop) keep.push(seg);
    p += 2 + len;
  }
  if (keep.length < 2 || keep[keep.length - 1][1] !== 0xda) return null;
  const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0));
  let o = 0;
  for (const k of keep) { out.set(k, o); o += k.length; }
  return out;
}
