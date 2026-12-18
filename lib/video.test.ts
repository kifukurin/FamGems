import assert from "node:assert/strict";
import test from "node:test";
import { cleanVideo, moovLooksClean, parseIso6709, readMoov, type Piece } from "./video.ts";

// Builds MP4 boxes by hand, so the tests need no video files.
const enc = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
function box(type: string, ...parts: Uint8Array[]) {
  const body = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(8 + body);
  new DataView(out.buffer).setUint32(0, 8 + body);
  out.set(enc(type), 4);
  let p = 8;
  for (const part of parts) { out.set(part, p); p += part.length; }
  return out;
}
const u32 = (...n: number[]) => { const b = new Uint8Array(4 * n.length); n.forEach((v, i) => new DataView(b.buffer).setUint32(i * 4, v)); return b; };
const MAC = (iso: string) => (Date.parse(iso) - Date.UTC(1904, 0, 1)) / 1000;

// mvhd version 0: flags, created, modified, timescale, duration, then the rest.
const mvhd = (created: number, scale: number, duration: number) => box("mvhd", u32(0, created, created, scale, duration), new Uint8Array(80));
function appleMeta(values: Record<string, string>) {
  const names = Object.keys(values);
  const keys = box("keys", u32(0, names.length), ...names.map((n) => box("mdta", enc(n))));
  const items = names.map((n, i) => box(String.fromCharCode(0, 0, 0, i + 1), box("data", u32(1, 0), enc(values[n]))));
  return box("meta", box("hdlr", u32(0, 0), enc("mdta"), new Uint8Array(13)), keys, box("ilst", ...items));
}
const PLACE = "+01.2903+103.8519+010.000/";
function iphoneLikeVideo() {
  const moov = box("moov",
    mvhd(MAC("2025-06-01T01:15:00Z"), 600, 600 * 42),
    box("trak", box("tkhd", new Uint8Array(84)), box("udta", box("\u00a9xyz", enc("\u0000\u0019\u0015\u00c7" + PLACE)))),
    appleMeta({ "com.apple.quicktime.creationdate": "2025-06-01T09:15:00+0800", "com.apple.quicktime.location.ISO6709": PLACE }),
    box("udta", box("\u00a9xyz", enc("\u0000\u0019\u0015\u00c7" + PLACE))));
  const file = new Uint8Array([...box("ftyp", enc("qt  "), u32(0)), ...box("wide"), ...box("mdat", new Uint8Array(500).fill(7)), ...moov,
    ...box("uuid", enc("XMP-ish data with GPS"))]);
  return file;
}
const join = (file: Uint8Array, pieces: Piece[]) =>
  new Uint8Array(pieces.flatMap((p) => [...(p instanceof Uint8Array ? p : file.subarray(p.start, p.end))]));
const has = (b: Uint8Array, s: string) => new TextDecoder("latin1").decode(b).includes(s);

test("reads length, local date and place before cleaning", async () => {
  const file = iphoneLikeVideo();
  const { info } = await cleanVideo(async (s, e) => file.subarray(s, e), file.length);
  assert.equal(info.durationMs, 42000);
  assert.deepEqual(info.taken, { date: "2025-06-01", iso: "2025-06-01T01:15:00.000Z" });
  assert.deepEqual(info.gps, { lat: 1.2903, lng: 103.8519 });
});

test("cleaning removes every trace of the place, keeps the size and the pictures", async () => {
  const file = iphoneLikeVideo();
  assert.ok(has(file, "103.8519"));
  const { pieces } = await cleanVideo(async (s, e) => file.subarray(s, e), file.length);
  const clean = join(file, pieces);
  assert.equal(clean.length, file.length);
  for (const s of ["103.8519", "ISO6709", "\u00a9xyz", "creationdate", "GPS"]) assert.ok(!has(clean, s), `"${s}" is gone`);
  // The picture data is untouched, and the length is still readable.
  assert.ok(clean.includes(7));
  const moovAt = new TextDecoder("latin1").decode(clean).indexOf("moov") - 4;
  assert.equal(readMoov(clean.subarray(moovAt)).durationMs, 42000);
  assert.ok(moovLooksClean(clean.subarray(moovAt, moovAt + new DataView(clean.buffer).getUint32(moovAt))));
});

test("the original file is not changed", async () => {
  const file = iphoneLikeVideo();
  const copy = file.slice();
  await cleanVideo(async (s, e) => file.subarray(s, e), file.length);
  assert.deepEqual(file, copy);
});

test("refuses things that aren't videos", async () => {
  const notVideo = enc("\u00ff\u00d8\u00ff\u00e0 this is a jpeg, not a video at all");
  await assert.rejects(cleanVideo(async (s, e) => notVideo.subarray(s, e), notVideo.length));
  const noPictures = box("moov", mvhd(0, 600, 600));
  await assert.rejects(cleanVideo(async (s, e) => noPictures.subarray(s, e), noPictures.length));
  const truncated = iphoneLikeVideo().subarray(0, 200);
  await assert.rejects(cleanVideo(async (s, e) => truncated.subarray(s, e), truncated.length));
});

test("an index that still mentions a location fails the check", () => {
  const moov = box("moov", mvhd(0, 600, 600), box("trak", box("stbl", enc("....location...."))));
  assert.equal(moovLooksClean(moov), false);
});

test("reads ISO 6709 places", () => {
  assert.deepEqual(parseIso6709("+01.2903+103.8519+010.000/"), { lat: 1.2903, lng: 103.8519 });
  assert.deepEqual(parseIso6709("-33.8688+151.2093/"), { lat: -33.8688, lng: 151.2093 });
  assert.equal(parseIso6709("nonsense"), undefined);
  assert.equal(parseIso6709("+99.0+10.0/"), undefined);
});
