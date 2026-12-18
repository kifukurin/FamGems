import assert from "node:assert/strict";
import test from "node:test";
import { appendPage, cleanFilter, countByMonth, dayLabel, groupByMonth, monthAfter, monthLabel, searchWords, type TimelineItem } from "./timeline.ts";

const item = (id: string, date: string): TimelineItem =>
  ({ id, date, note: "", visibility: "family", picture: null, video: false, voice: false, ages: [], reactions: [] });

test("labels months and days", () => {
  assert.equal(monthLabel("2026-12-01"), "December 2026");
  assert.equal(monthLabel("2026-12-31"), "December 2026");
  assert.equal(dayLabel("2026-12-15"), "Tue 15 December");
});

test("groups memories by month, keeping their order", () => {
  const groups = groupByMonth([
    item("a", "2026-12-15"), item("b", "2026-12-01"), item("c", "2026-11-30"), item("d", "2025-11-02"),
  ]);
  assert.deepEqual(groups.map((g) => [g.label, g.items.map((i) => i.id).join("")]), [
    ["December 2026", "ab"], ["November 2026", "c"], ["November 2025", "d"],
  ]);
  assert.deepEqual(groupByMonth([]), []);
});

test("adds a page without repeating memories already shown", () => {
  const shown = [item("a", "2026-12-15"), item("b", "2026-12-01")];
  const next = [item("b", "2026-12-01"), item("c", "2026-11-30")];
  assert.deepEqual(appendPage(shown, next).map((i) => i.id), ["a", "b", "c"]);
});

test("keeps only sensible filters", () => {
  const id = "0b9f4a4e-2c1d-4e8a-9f3b-1a2b3c4d5e6f";
  assert.deepEqual(cleanFilter({ childId: id, month: "2024-03", q: " beach " }), { childId: id, month: "2024-03", q: "beach" });
  assert.deepEqual(cleanFilter({ childId: "x", month: "2024-13", q: "a" }), {});
  assert.deepEqual(cleanFilter(null), {});
  assert.deepEqual(cleanFilter({ month: "2024-3", q: 5 }), {});
});

test("the month after", () => {
  assert.equal(monthAfter("2024-03"), "2024-04-01");
  assert.equal(monthAfter("2024-12"), "2025-01-01");
});

test("search words: every word, wildcards made harmless", () => {
  assert.deepEqual(searchWords("  Beach   sand "), ["%Beach%", "%sand%"]);
  assert.deepEqual(searchWords("100% a_b c\\d"), ["%100\\%%", "%a\\_b%", "%c\\\\d%"]);
  assert.deepEqual(searchWords("* a"), []);
  assert.equal(searchWords("one two three four five six").length, 5);
});

test("counts memories per month", () => {
  assert.deepEqual(countByMonth(["2026-12-15", "2026-12-01", "2025-03-09"]), [
    { month: "2026-12", label: "December 2026", count: 2 },
    { month: "2025-03", label: "March 2025", count: 1 },
  ]);
});
