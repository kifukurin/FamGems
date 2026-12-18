import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMemoryInput, MAX_PHOTOS } from "./memory-input.ts";

const A = "11111111-1111-4111-8111-111111111111";
const good = { date: "2024-03-09", note: "  First steps!  ", visibility: "family", childIds: [A, A], removePhotoIds: [], newPhotos: [] };

test("accepts a normal memory and tidies it", () => {
  assert.deepEqual(checkMemoryInput(good, 2026), {
    date: "2024-03-09", note: "First steps!", visibility: "family", childIds: [A], removePhotoIds: [], newPhotos: [],
  });
});

test("needs a real date", () => {
  for (const date of ["", "2024-02-30", "2024-13-01", "09/03/2024", "1899-12-31", "2028-01-01"]) {
    assert.equal(typeof checkMemoryInput({ ...good, date }, 2026), "string", date);
  }
  assert.equal(typeof checkMemoryInput({ ...good, date: "2027-01-01" }, 2026), "object");
});

test("only private or family", () => {
  assert.equal(typeof checkMemoryInput({ ...good, visibility: "public" }, 2026), "string");
  assert.equal(typeof checkMemoryInput({ ...good, visibility: undefined }, 2026), "string");
});

test("rejects ids that aren't ids", () => {
  assert.equal(typeof checkMemoryInput({ ...good, childIds: ["x' or 1=1"] }, 2026), "string");
  assert.equal(typeof checkMemoryInput({ ...good, id: "abc" }, 2026), "string");
});

test("checks photo details and the photo limit", () => {
  const p = { width: 2560, height: 1920, bytes: 400000, takenAt: "2024-03-09T06:05:33.000Z" };
  const ok = checkMemoryInput({ ...good, newPhotos: [p, { ...p, takenAt: "nonsense" }] }, 2026);
  assert.ok(typeof ok === "object");
  assert.equal(ok.newPhotos[1].takenAt, null);
  assert.equal(typeof checkMemoryInput({ ...good, newPhotos: [{ ...p, bytes: 50 * 1024 * 1024 }] }, 2026), "string");
  assert.equal(typeof checkMemoryInput({ ...good, newPhotos: [{ ...p, width: -1 }] }, 2026), "string");
  // Small previews: optional, and must be a sensible size
  assert.equal(ok.newPhotos[0].previewBytes, null);
  const withPreview = checkMemoryInput({ ...good, newPhotos: [{ ...p, previewBytes: 40000 }] }, 2026);
  assert.ok(typeof withPreview !== "string" && withPreview.newPhotos[0].previewBytes === 40000);
  assert.equal(typeof checkMemoryInput({ ...good, newPhotos: [{ ...p, previewBytes: 5 * 1024 * 1024 }] }, 2026), "string");
  assert.equal(typeof checkMemoryInput({ ...good, newPhotos: [{ ...p, previewBytes: "big" }] }, 2026), "string");
  assert.equal(typeof checkMemoryInput({ ...good, newPhotos: Array(MAX_PHOTOS + 1).fill(p) }, 2026), "string");
});

test("limits the note length", () => {
  assert.equal(typeof checkMemoryInput({ ...good, note: "x".repeat(10001) }, 2026), "string");
});

test("location: a place, a removal, or no change", () => {
  const withPlace = checkMemoryInput({ ...good, location: { lat: 1.29, lng: 103.85 } }, 2026);
  assert.ok(typeof withPlace === "object");
  assert.deepEqual(withPlace.location, { lat: 1.29, lng: 103.85 });
  const removed = checkMemoryInput({ ...good, location: null }, 2026);
  assert.ok(typeof removed === "object" && removed.location === null);
  const unchanged = checkMemoryInput(good, 2026);
  assert.ok(typeof unchanged === "object" && !("location" in unchanged));
  for (const location of [{ lat: 91, lng: 0 }, { lat: 0, lng: -181 }, { lat: "1", lng: 2 }, { lat: NaN, lng: 0 }, "here"]) {
    assert.equal(typeof checkMemoryInput({ ...good, location }, 2026), "string", JSON.stringify(location));
  }
});

test("videos and voice notes", () => {
  const photo = { width: 100, height: 80, bytes: 1000, takenAt: null };
  const video = { kind: "video", type: "video/quicktime", width: 1920, height: 1080, bytes: 50_000_000, takenAt: "2025-06-01T01:15:00Z", previewBytes: 30000, durationMs: 42000 };
  const voice = { kind: "voice", type: "audio/mp4", bytes: 500_000, durationMs: 90000, width: 5, height: 5, takenAt: "2025-06-01T01:15:00Z", previewBytes: 9 };
  const ok = checkMemoryInput({ ...good, newPhotos: [photo, video, voice] }, 2026);
  assert.ok(typeof ok !== "string");
  assert.deepEqual(ok.newPhotos.map((p) => p.kind), ["photo", "video", "voice"]);
  assert.equal(ok.newPhotos[0].type, "image/jpeg");
  assert.equal(ok.newPhotos[1].durationMs, 42000);
  // A voice note has no size on screen, preview or date of its own.
  assert.deepEqual([ok.newPhotos[2].width, ok.newPhotos[2].previewBytes, ok.newPhotos[2].takenAt], [null, null, null]);

  const bad = (p: object) => checkMemoryInput({ ...good, newPhotos: [p] }, 2026);
  assert.equal(bad({ ...video, durationMs: 75000 }), "Videos can be up to 1 minute.");
  assert.equal(bad({ ...video, durationMs: undefined }), "Videos can be up to 1 minute.");
  assert.equal(bad({ ...voice, durationMs: 130000 }), "Voice notes can be up to 2 minutes.");
  assert.equal(bad({ ...video, type: "video/x-msvideo" }), "That kind of video can't be added.");
  assert.equal(bad({ ...video, bytes: 600 * 1024 * 1024 }), "That video is too big to upload.");
  assert.equal(typeof bad({ ...voice, type: "text/html" }), "string");
  assert.equal(typeof bad({ ...video, kind: "script" }), "string");
  assert.equal(checkMemoryInput({ ...good, newPhotos: [video, video, video, video] }, 2026), "Up to 3 videos per memory.");
  assert.equal(checkMemoryInput({ ...good, newPhotos: [voice, voice] }, 2026), "One voice note per memory.");
  assert.equal(checkMemoryInput({ ...good, newPhotos: [...Array(9).fill(photo), video, video] }, 2026),
    `Up to ${MAX_PHOTOS} photos and videos per memory.`);
  // A voice note doesn't count towards the 10.
  assert.ok(typeof checkMemoryInput({ ...good, newPhotos: [...Array(8).fill(photo), video, video, voice] }, 2026) !== "string");
});
