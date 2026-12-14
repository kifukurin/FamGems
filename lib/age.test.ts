import assert from "node:assert/strict";
import { test } from "node:test";
import { ageLabel, today } from "./age.ts";

const cases: [string, string, string][] = [
  ["2026-03-10", "2026-03-09", "Not born yet"],
  ["2026-03-10", "2026-03-10", "Born today"],
  ["2026-03-10", "2026-03-11", "1 day"],
  ["2026-03-10", "2026-03-23", "13 days"],
  ["2026-03-10", "2026-03-24", "2 weeks"],
  ["2026-03-10", "2026-05-09", "8 weeks"],
  ["2026-03-10", "2026-05-10", "2 months"],
  ["2026-03-10", "2026-05-24", "2 months, 2 weeks"],
  ["2026-03-10", "2027-03-10", "12 months"],
  ["2026-03-10", "2028-03-09", "23 months, 4 weeks"],
  ["2026-03-10", "2028-03-10", "2 years"],
  ["2026-03-10", "2028-04-10", "2 years, 1 month"],
  ["2026-03-10", "2033-02-28", "6 years, 11 months"],
  // Born on the 31st: the 30th of a 30-day month is the monthiversary.
  ["2026-01-31", "2026-04-30", "3 months"],
  ["2026-01-31", "2026-04-29", "2 months, 4 weeks"],
  // Leap day birthday.
  ["2024-02-29", "2026-02-28", "2 years"],
  ["2024-02-29", "2026-02-27", "23 months, 4 weeks"],
];

for (const [born, on, expected] of cases) {
  test(`${born} → ${on}: ${expected}`, () => assert.equal(ageLabel(born, on), expected));
}

test("rejects dates in other formats", () => {
  assert.throws(() => ageLabel("10/03/2026", "2026-03-10"));
});

test("today() gives a YYYY-MM-DD date", () => {
  assert.match(today("Asia/Singapore"), /^\d{4}-\d{2}-\d{2}$/);
});
