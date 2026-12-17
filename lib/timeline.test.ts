import assert from "node:assert/strict";
import test from "node:test";
import { appendPage, dayLabel, groupByMonth, monthLabel, type TimelineItem } from "./timeline.ts";

const item = (id: string, date: string): TimelineItem =>
  ({ id, date, note: "", visibility: "family", picture: null, ages: [], reactions: [] });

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
