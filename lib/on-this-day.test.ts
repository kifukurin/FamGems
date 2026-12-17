import assert from "node:assert/strict";
import test from "node:test";
import { earlierDates, yearsAgo } from "./on-this-day.ts";

test("lists today's date in earlier years, newest first", () => {
  assert.deepEqual(earlierDates("2026-12-17", 3), ["2025-12-17", "2024-12-17", "2023-12-17"]);
  assert.equal(earlierDates("2026-12-17").length, 100);
  assert.ok(!earlierDates("2026-12-17").includes("2026-12-17"), "never today itself");
});

test("29 February memories appear on 28 February in other years", () => {
  assert.deepEqual(earlierDates("2027-02-28", 4), ["2026-02-28", "2025-02-28", "2024-02-28", "2024-02-29", "2023-02-28"]);
  // In a leap year, the 29th has its own day.
  assert.deepEqual(earlierDates("2028-02-28", 4), ["2027-02-28", "2026-02-28", "2025-02-28", "2024-02-28"]);
  assert.deepEqual(earlierDates("2028-02-29", 8), ["2024-02-29", "2020-02-29"]);
});

test("says how long ago", () => {
  assert.equal(yearsAgo("2026-12-17", "2025-12-17"), "1 year ago");
  assert.equal(yearsAgo("2026-12-17", "2020-12-17"), "6 years ago");
});
