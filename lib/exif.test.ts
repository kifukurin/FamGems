import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExifDate, readPhotoInfo, stripMetadata, takenAtIso } from "./exif.ts";

// Builds a tiny fake JPEG with an EXIF section, the way phones write them.
function fakeJpeg(opts: {
  littleEndian?: boolean;
  original?: string;
  offset?: string;
  dateTime?: string;
  gps?: boolean;
  at?: { lat: [number, number, number]; ns: string; lng: [number, number, number]; ew: string };
  extra?: number[][]; // more sections to add before the image data
}): Uint8Array {
  const le = opts.littleEndian ?? true;
  const out: number[] = [];
  const u16 = (v: number) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = (v: number) =>
    le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const str = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);

  type Entry = { tag: number; type: number; count: number; data: number[] | null; value?: number };
  // Lays out directories one after another; long values go after each directory.
  const dirs: { name: string; entries: Entry[] }[] = [];
  const ifd0: Entry[] = [];
  const exif: Entry[] = [];
  const gps: Entry[] = [];
  if (opts.dateTime) ifd0.push({ tag: 0x0132, type: 2, count: str(opts.dateTime).length, data: str(opts.dateTime) });
  if (opts.original) exif.push({ tag: 0x9003, type: 2, count: str(opts.original).length, data: str(opts.original) });
  if (opts.offset) exif.push({ tag: 0x9011, type: 2, count: str(opts.offset).length, data: str(opts.offset) });
  if (opts.gps && !opts.at) gps.push({ tag: 0x0001, type: 2, count: 2, data: str("N") });
  if (opts.at) {
    // Each of degrees/minutes/seconds is a fraction: value×100 / 100.
    const rat = (v: [number, number, number]) => v.flatMap((x) => [...u32(Math.round(x * 100)), ...u32(100)]);
    gps.push({ tag: 1, type: 2, count: 2, data: str(opts.at.ns) });
    gps.push({ tag: 2, type: 5, count: 3, data: rat(opts.at.lat) });
    gps.push({ tag: 3, type: 2, count: 2, data: str(opts.at.ew) });
    gps.push({ tag: 4, type: 5, count: 3, data: rat(opts.at.lng) });
  }
  if (exif.length) ifd0.push({ tag: 0x8769, type: 4, count: 1, data: null });
  if (gps.length) ifd0.push({ tag: 0x8825, type: 4, count: 1, data: null });
  dirs.push({ name: "ifd0", entries: ifd0 });
  if (exif.length) dirs.push({ name: "exif", entries: exif });
  if (gps.length) dirs.push({ name: "gps", entries: gps });

  const size = (d: { entries: Entry[] }) =>
    2 + d.entries.length * 12 + 4 + d.entries.reduce((s, e) => s + (e.data && e.data.length > 4 ? e.data.length : 0), 0);
  const starts: Record<string, number> = {};
  let at = 8;
  for (const d of dirs) { starts[d.name] = at; at += size(d); }

  const tiff: number[] = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8)];
  for (const d of dirs) {
    let extra = starts[d.name] + 2 + d.entries.length * 12 + 4;
    const tail: number[] = [];
    tiff.push(...u16(d.entries.length));
    for (const e of d.entries) {
      tiff.push(...u16(e.tag), ...u16(e.type), ...u32(e.count));
      if (e.data === null) tiff.push(...u32(starts[e.tag === 0x8769 ? "exif" : "gps"]));
      else if (e.data.length <= 4) tiff.push(...e.data, ...Array(4 - e.data.length).fill(0));
      else { tiff.push(...u32(extra)); tail.push(...e.data); extra += e.data.length; }
    }
    tiff.push(...u32(0), ...tail);
  }

  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  out.push(0xff, 0xd8);
  out.push(0xff, 0xe0, 0, 4, 0, 0); // an unrelated section first, like real photos
  out.push(0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255, ...app1);
  for (const seg of opts.extra ?? []) out.push(...seg);
  out.push(0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9);
  return Uint8Array.from(out);
}

test("reads the date the photo was taken, with its time zone", () => {
  const info = readPhotoInfo(fakeJpeg({ original: "2024:03:09 14:05:33", offset: "+08:00" }));
  assert.equal(info.hasExif, true);
  assert.equal(info.hasGps, false);
  assert.deepEqual(info.taken, { date: "2024-03-09", time: "14:05:33", offset: "+08:00" });
});

test("works with big-endian files (some cameras)", () => {
  const info = readPhotoInfo(fakeJpeg({ littleEndian: false, original: "2023:12:31 23:59:59", gps: true }));
  assert.deepEqual(info.taken, { date: "2023-12-31", time: "23:59:59" });
  assert.equal(info.hasGps, true);
});

test("finds location data", () => {
  assert.equal(readPhotoInfo(fakeJpeg({ gps: true })).hasGps, true);
  assert.equal(readPhotoInfo(fakeJpeg({ original: "2024:01:01 00:00:00" })).hasGps, false);
});

test("falls back to the general date when there is no 'taken' date", () => {
  const info = readPhotoInfo(fakeJpeg({ dateTime: "2022:02:22 10:00:00" }));
  assert.deepEqual(info.taken, { date: "2022-02-22", time: "10:00:00" });
});

test("a photo without EXIF has nothing", () => {
  const plain = Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
  assert.deepEqual(readPhotoInfo(plain), { hasExif: false, hasGps: false });
});

test("damaged or non-JPEG files don't crash", () => {
  assert.deepEqual(readPhotoInfo(new Uint8Array()), { hasExif: false, hasGps: false });
  assert.deepEqual(readPhotoInfo(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), { hasExif: false, hasGps: false });
  const cut = fakeJpeg({ original: "2024:03:09 14:05:33", gps: true }).slice(0, 40);
  assert.doesNotThrow(() => readPhotoInfo(cut));
  // Random bytes after a JPEG start
  const junk = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 20, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 42, 0, 255, 255, 255, 255, 1, 2]);
  assert.doesNotThrow(() => readPhotoInfo(junk));
});

test("rejects impossible dates", () => {
  assert.equal(parseExifDate("0000:00:00 00:00:00"), undefined);
  assert.equal(parseExifDate("2023:02:29 10:00:00"), undefined);
  assert.equal(parseExifDate("2024:13:01 10:00:00"), undefined);
  assert.deepEqual(parseExifDate("2024:02:29 10:00:00"), { date: "2024-02-29", time: "10:00:00" });
  assert.equal(parseExifDate(undefined), undefined);
});

test("ignores a malformed time zone", () => {
  assert.deepEqual(parseExifDate("2024:05:01 08:00:00", "GMT+8"), { date: "2024-05-01", time: "08:00:00" });
});

test("works out the exact moment only when the time zone is known", () => {
  assert.equal(takenAtIso({ date: "2024-03-09", time: "14:05:33", offset: "+08:00" }), "2024-03-09T06:05:33.000Z");
  assert.equal(takenAtIso({ date: "2024-03-09", time: "14:05:33" }), null);
  assert.equal(takenAtIso(undefined), null);
});

test("reads where the photo was taken", () => {
  const north = readPhotoInfo(fakeJpeg({ at: { lat: [1, 17, 30], ns: "N", lng: [103, 51, 0], ew: "E" } }));
  assert.equal(north.hasGps, true);
  assert.deepEqual(north.gps, { lat: 1.291667, lng: 103.85 });
  const southWest = readPhotoInfo(fakeJpeg({ littleEndian: false, at: { lat: [33, 52, 4.2], ns: "S", lng: [151, 12, 36], ew: "W" } }));
  assert.deepEqual(southWest.gps, { lat: -33.867833, lng: -151.21 });
  // GPS section without coordinates: counts as location data, but no place
  const partial = readPhotoInfo(fakeJpeg({ gps: true }));
  assert.equal(partial.hasGps, true);
  assert.equal(partial.gps, undefined);
});

// A section: marker, length, then the bytes.
const section = (marker: number, bytes: number[]) => [0xff, marker, (bytes.length + 2) >> 8, (bytes.length + 2) & 255, ...bytes];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

test("strips every hidden-details section but keeps the picture and its colours", () => {
  const icc = section(0xe2, [...ascii("ICC_PROFILE"), 0, 1, 1, 9, 9, 9]);
  const xmp = section(0xe1, [...ascii("http://ns.adobe.com/xap/1.0/"), 0, ...ascii("<x:xmpmeta/>")]);
  const iptc = section(0xed, ascii("Photoshop 3.0 caption"));
  const comment = section(0xfe, ascii("a comment"));
  const original = fakeJpeg({
    original: "2024:03:09 14:05:33", at: { lat: [1, 17, 30], ns: "N", lng: [103, 51, 0], ew: "E" },
    extra: [icc, xmp, iptc, comment],
  });
  const clean = stripMetadata(original);
  assert.ok(clean);
  assert.deepEqual(readPhotoInfo(clean), { hasExif: false, hasGps: false });
  const text = String.fromCharCode(...clean);
  assert.ok(text.includes("ICC_PROFILE"), "colour profile kept");
  for (const gone of ["Exif", "xmpmeta", "caption", "a comment"]) assert.ok(!text.includes(gone), `${gone} removed`);
  // Header and image data are unchanged
  assert.deepEqual([...clean.subarray(0, 2)], [0xff, 0xd8]);
  assert.deepEqual([...clean.subarray(-9)], [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
});

test("stripping refuses things that aren't JPEGs", () => {
  assert.equal(stripMetadata(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(stripMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 200])), null); // cut short
  assert.equal(stripMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])), null); // no picture
});
