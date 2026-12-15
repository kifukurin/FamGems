import assert from "node:assert/strict";
import test from "node:test";
import { expiredKeys, isSafePhotoPath, planPhotos, tooManyDeleted } from "./backup-plan.ts";

test("planPhotos copies only new files and retires only removed ones", () => {
  const plan = planPhotos(["a/1.jpg", "a/2.jpg", "b/3.jpg"], ["a/1.jpg", "old/9.jpg"]);
  assert.deepEqual(plan.copy, ["a/2.jpg", "b/3.jpg"]);
  assert.deepEqual(plan.retire, ["old/9.jpg"]);
});

test("planPhotos does nothing when the backup is up to date", () => {
  assert.deepEqual(planPhotos(["x"], ["x"]), { copy: [], retire: [] });
});

test("tooManyDeleted allows a few deletions but stops a mass deletion", () => {
  assert.equal(tooManyDeleted(3, 5), false);      // small numbers are always fine
  assert.equal(tooManyDeleted(10, 10), false);
  assert.equal(tooManyDeleted(15, 1000), false);  // 1.5%
  assert.equal(tooManyDeleted(300, 1000), true);  // 30%: wrong project?
  assert.equal(tooManyDeleted(1000, 1000), true); // everything gone
});

test("expiredKeys removes old nightly exports and deleted photos after 30 days", () => {
  const keys = [
    "daily/2026-11-14/database.tar.gz",   // 31 days: remove
    "daily/2026-11-15/database.tar.gz",   // 30 days: keep
    "deleted/2026-10-01/f/m/p.jpg",       // remove
    "deleted/2026-12-14/f/m/p.jpg",       // keep
    "pre-release/2026-10-01T010203Z-abc1234.tar.gz", // 75 days: keep
    "pre-release/2026-09-01T010203Z-abc1234.tar.gz", // 105 days: remove
    "photos/2020-01-01/whatever.jpg",     // current photos: never
    "daily/not-a-date/x",                 // unexpected: never
    "daily/2026-13-45/x",                 // not a real date: never
  ];
  assert.deepEqual(expiredKeys(keys, "2026-12-15"), [
    "daily/2026-11-14/database.tar.gz",
    "deleted/2026-10-01/f/m/p.jpg",
    "pre-release/2026-09-01T010203Z-abc1234.tar.gz",
  ]);
});

test("isSafePhotoPath accepts app photo paths only", () => {
  const f = "11111111-1111-1111-1111-111111111111";
  const m = "22222222-2222-2222-2222-222222222222";
  assert.equal(isSafePhotoPath(`${f}/${m}/abc-preview.jpg`), true);
  assert.equal(isSafePhotoPath(`${f}/${m}/../x.jpg`), false);
  assert.equal(isSafePhotoPath(`${f}/x.jpg`), false);
  assert.equal(isSafePhotoPath(`/etc/passwd`), false);
});
