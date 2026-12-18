// Cleans a video file on the phone before upload, and reads its details.
//
// MP4 and iPhone .mov files are built from nested "boxes". The pictures and
// sound live in one big box (mdat); everything else is small boxes in front
// of or behind it. Where a video was filmed, the camera model and similar
// details are kept in boxes called "udta", "meta" and "uuid".
//
// Cleaning turns each of those boxes into a "free" box (filler that every
// player skips) of exactly the same size, with its contents wiped to zeros.
// Nothing moves, so the video plays exactly as before, but the location is
// gone. Afterwards a check reads the result again and refuses the file if
// any of those boxes, or any sign of a location, is still there.
//
// The date, length and place are read BEFORE cleaning (the place is saved
// separately, for owners and editors only, as for photos).
//
// Works on the phone (on a File, reading only the small boxes, never the
// whole video into memory) and in tests (on bytes).

export type VideoInfo = {
  durationMs: number;
  taken?: { date: string; iso: string }; // "YYYY-MM-DD" (local), and the exact moment
  gps?: { lat: number; lng: number };
};

/** Reads part of the file: bytes from start up to (not including) end. */
export type Reader = (start: number, end: number) => Promise<Uint8Array>;
/** The cleaned file, as pieces: unchanged ranges of the original, or new bytes. */
export type Piece = { start: number; end: number } | Uint8Array;

const MAX_MOOV = 64 * 1024 * 1024; // the index box; real ones are well under 10 MB
const WIPE = new Set(["udta", "meta", "uuid", "XMP_"]);
// Boxes that only hold other boxes, which may hold boxes to wipe.
const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf"]);
// Text that must never be left in the index once cleaned (long enough not
// to turn up by chance in the index's number tables).
const TELLTALES = ["ISO6709", "location", "\u00a9xyz"];

type Box = { type: string; start: number; size: number; header: number };

const type4 = (b: Uint8Array, p: number) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
const u32 = (b: Uint8Array, p: number) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
const u64 = (b: Uint8Array, p: number) => u32(b, p) * 2 ** 32 + u32(b, p + 4);

// One box header at p (within limit). Null if it isn't a sensible box.
function boxAt(b: Uint8Array, p: number, limit: number): Box | null {
  if (p + 8 > limit) return null;
  let size = u32(b, p);
  let header = 8;
  if (size === 1) {
    if (p + 16 > limit) return null;
    size = u64(b, p + 8);
    header = 16;
  } else if (size === 0) size = limit - p; // runs to the end
  if (size < header || p + size > limit) return null;
  return { type: type4(b, p + 4), start: p, size, header };
}

function children(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  for (let p = from; p < to; ) {
    const box = boxAt(b, p, to);
    if (!box) throw new Error("damaged video index");
    out.push(box);
    p += box.size;
  }
  return out;
}

/** Turns the box into same-sized filler with nothing in it. */
function wipe(b: Uint8Array, box: Box) {
  b.fill(0, box.start, box.start + box.size);
  if (box.header === 16) {
    b.set([0, 0, 0, 1], box.start);
    b.set([0x66, 0x72, 0x65, 0x65], box.start + 4);
    const big = new DataView(b.buffer, b.byteOffset + box.start + 8, 8);
    big.setUint32(0, Math.floor(box.size / 2 ** 32));
    big.setUint32(4, box.size >>> 0);
  } else {
    new DataView(b.buffer, b.byteOffset + box.start, 4).setUint32(0, box.size);
    b.set([0x66, 0x72, 0x65, 0x65], box.start + 4); // "free"
  }
}

/** Wipes every udta/meta/uuid box inside the index (moov), in place. */
export function scrubMoov(moov: Uint8Array) {
  const walk = (from: number, to: number) => {
    for (const box of children(moov, from, to)) {
      if (WIPE.has(box.type)) wipe(moov, box);
      else if (CONTAINERS.has(box.type)) walk(box.start + box.header, box.start + box.size);
    }
  };
  const top = boxAt(moov, 0, moov.length);
  if (!top || top.type !== "moov") throw new Error("not a video index");
  walk(top.header, top.size);
}

/** True if the index still has anything that could say where it was filmed. */
export function moovLooksClean(moov: Uint8Array): boolean {
  const walk = (from: number, to: number): boolean =>
    children(moov, from, to).every((box) =>
      !WIPE.has(box.type) && (!CONTAINERS.has(box.type) || walk(box.start + box.header, box.start + box.size)));
  const text = new TextDecoder("latin1").decode(moov);
  try {
    return walk(8, moov.length) && !TELLTALES.some((t) => text.includes(t));
  } catch {
    return false; // can't be read through, so can't be trusted
  }
}

// ---- Reading the details (before cleaning) ---------------------------------

const MAC_EPOCH = Date.UTC(1904, 0, 1);

export function readMoov(moov: Uint8Array): VideoInfo {
  const info: VideoInfo = { durationMs: 0 };
  const top = children(moov, 8, moov.length);

  const mvhd = top.find((b) => b.type === "mvhd");
  if (mvhd) {
    const p = mvhd.start + 8;
    const v1 = moov[p] === 1;
    const created = v1 ? u64(moov, p + 4) : u32(moov, p + 4);
    const scale = u32(moov, p + (v1 ? 20 : 12));
    const duration = v1 ? u64(moov, p + 24) : u32(moov, p + 16);
    if (scale > 0) info.durationMs = Math.round((duration / scale) * 1000);
    const when = MAC_EPOCH + created * 1000;
    if (created > 0 && when > Date.UTC(2000, 0, 1)) {
      const d = new Date(when);
      info.taken = { date: localDate(d), iso: d.toISOString() };
    }
  }

  // iPhone: moov/meta holds named values, including the local date and
  // place (other apps put the same meta inside moov/udta).
  const udta = top.find((b) => b.type === "udta");
  const inUdta = udta ? children(moov, udta.start + 8, udta.start + udta.size) : [];
  for (const meta of [...top, ...inUdta].filter((b) => b.type === "meta")) {
    const values = metaValues(moov, meta);
    const made = values.get("com.apple.quicktime.creationdate");
    const m = made?.match(/^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}/);
    const when = made ? Date.parse(made.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")) : NaN;
    if (m && !Number.isNaN(when)) info.taken = { date: m[1], iso: new Date(when).toISOString() };
    info.gps ??= parseIso6709(values.get("com.apple.quicktime.location.ISO6709"));
  }
  // Older style: moov/udta/©xyz.
  const xyz = inUdta.find((b) => b.type === "\u00a9xyz");
  if (!info.gps && xyz && xyz.size > 12) {
    const len = (moov[xyz.start + 8] << 8) | moov[xyz.start + 9];
    const text = new TextDecoder().decode(moov.subarray(xyz.start + 12, Math.min(xyz.start + 12 + len, xyz.start + xyz.size)));
    info.gps = parseIso6709(text);
  }
  return info;
}

// The "keys" list and the "ilst" values that go with them, as text.
function metaValues(b: Uint8Array, meta: Box): Map<string, string> {
  const out = new Map<string, string>();
  try {
    let from = meta.start + meta.header;
    // QuickTime's meta has no version field; the MP4 kind has 4 bytes of it.
    if (!boxAt(b, from, meta.start + meta.size) || !/^[a-z]{4}$/.test(type4(b, from + 4))) from += 4;
    const kids = children(b, from, meta.start + meta.size);
    const keys = kids.find((k) => k.type === "keys");
    const ilst = kids.find((k) => k.type === "ilst");
    if (!keys || !ilst) return out;
    const names: string[] = [];
    let p = keys.start + 16;
    for (let i = 0; i < u32(b, keys.start + 12) && p + 8 <= keys.start + keys.size; i++) {
      const size = u32(b, p);
      if (size < 8) break;
      names.push(new TextDecoder().decode(b.subarray(p + 8, p + size)));
      p += size;
    }
    for (const item of children(b, ilst.start + 8, ilst.start + ilst.size)) {
      const name = names[u32(b, item.start + 4) - 1];
      const data = children(b, item.start + 8, item.start + item.size).find((d) => d.type === "data");
      if (name && data && data.size > 16) out.set(name, new TextDecoder().decode(b.subarray(data.start + 16, data.start + data.size)));
    }
  } catch {
    // An unusual layout: just no details.
  }
  return out;
}

/** "+01.2903+103.8519+012.000/" -> { lat: 1.2903, lng: 103.8519 } */
export function parseIso6709(s?: string): VideoInfo["gps"] {
  const m = s?.match(/^([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)/);
  if (!m) return undefined;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
}

function localDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---- The whole file ----------------------------------------------------------

/**
 * Reads a video's details and returns its cleaned version as pieces.
 * Throws if it isn't a video this can clean, or anything is left over.
 */
export async function cleanVideo(read: Reader, fileSize: number): Promise<{ pieces: Piece[]; info: VideoInfo }> {
  // The top-level boxes, reading only their headers.
  const top: Box[] = [];
  for (let p = 0; p < fileSize; ) {
    const head = await read(p, Math.min(p + 16, fileSize));
    if (head.length < 8) throw new Error("not a video this app can read");
    let size = u32(head, 0), header = 8;
    if (size === 1) {
      if (head.length < 16) throw new Error("not a video this app can read");
      size = u64(head, 8);
      header = 16;
    } else if (size === 0) size = fileSize - p; // runs to the end
    if (size < header || p + size > fileSize) throw new Error("not a video this app can read");
    top.push({ type: type4(head, 4), start: p, size, header });
    p += size;
  }
  const moovs = top.filter((b) => b.type === "moov");
  if (moovs.length !== 1 || !top.some((b) => b.type === "mdat")) throw new Error("not a video this app can read");
  const moovBox = moovs[0];
  if (moovBox.size > MAX_MOOV) throw new Error("video index too large");

  const moov = (await read(moovBox.start, moovBox.start + moovBox.size)).slice();
  const info = readMoov(moov);
  scrubMoov(moov);
  if (!moovLooksClean(moov)) throw new Error("hidden data left");

  const pieces: Piece[] = top.map((box) => {
    if (box === moovBox) return moov;
    if (WIPE.has(box.type)) {
      const filler = new Uint8Array(box.size);
      wipe(filler, { ...box, start: 0 });
      return filler;
    }
    return { start: box.start, end: box.start + box.size };
  });
  return { pieces, info };
}

/** For a File on the phone: the cleaned video, ready to upload, and its details. */
export async function cleanVideoFile(file: Blob): Promise<{ blob: Blob; info: VideoInfo }> {
  const read: Reader = async (s, e) => new Uint8Array(await file.slice(s, e).arrayBuffer());
  const { pieces, info } = await cleanVideo(read, file.size);
  const parts = pieces.map((p) => (p instanceof Uint8Array ? (p as Uint8Array<ArrayBuffer>) : file.slice(p.start, p.end)));
  return { blob: new Blob(parts, { type: file.type || "video/mp4" }), info };
}
