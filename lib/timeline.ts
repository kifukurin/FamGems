// The timeline: memories newest first, grouped by month, each with the
// children's ages on the day it happened. Shared by the server (first page)
// and the phone (older pages loaded while scrolling).

export type TimelineItem = {
  id: string;
  date: string; // YYYY-MM-DD
  note: string;
  visibility: "private" | "family";
  picture: string | null; // a short-lived link to the small preview
  ages: { name: string; age: string }[];
  reactions: { emoji: string; count: number }[]; // only ones someone chose
};

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** "December 2026" */
export function monthLabel(date: string) {
  return utc(date).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** "Mon 15 December" */
export function dayLabel(date: string) {
  return utc(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
}

/**
 * Puts the next page after the ones already shown, skipping any memory
 * shown already (a memory posted meanwhile shifts the pages by one).
 */
export function appendPage(shown: TimelineItem[], page: TimelineItem[]) {
  const seen = new Set(shown.map((m) => m.id));
  return [...shown, ...page.filter((m) => !seen.has(m.id))];
}

/** Consecutive memories from the same month, in order. */
export function groupByMonth(items: TimelineItem[]) {
  const groups: { month: string; label: string; items: TimelineItem[] }[] = [];
  for (const item of items) {
    const month = item.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last?.month === month) last.items.push(item);
    else groups.push({ month, label: monthLabel(item.date), items: [item] });
  }
  return groups;
}
