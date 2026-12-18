// The timeline: memories newest first, grouped by month, each with the
// children's ages on the day it happened. Shared by the server (first page)
// and the phone (older pages loaded while scrolling).

export type TimelineItem = {
  id: string;
  date: string; // YYYY-MM-DD
  note: string;
  visibility: "private" | "family";
  picture: string | null; // a short-lived link to the small preview
  video: boolean; // the picture is a video's (shows a ▶)
  voice: boolean; // has a voice note (shows a 🎙)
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

// ---- Which memories a timeline shows ----------------------------------

/** A timeline can show one child's memories, start from a month, or
 *  show only memories whose note has every word searched for. */
export type TimelineFilter = { childId?: string; month?: string; q?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Keeps only the parts of a filter that make sense (it may come from the address bar or the phone). */
export function cleanFilter(raw: unknown): TimelineFilter {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const f: TimelineFilter = {};
  if (typeof r.childId === "string" && UUID.test(r.childId)) f.childId = r.childId;
  if (typeof r.month === "string" && MONTH.test(r.month)) f.month = r.month;
  if (typeof r.q === "string" && searchWords(r.q).length) f.q = r.q.trim().slice(0, 100);
  return f;
}

/** "2024-03" -> "2024-04-01": memories from March 2024 and before are earlier than this. */
export function monthAfter(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/**
 * The words searched for, as patterns for the database ("beach sand" finds
 * notes with both words, anywhere, in any case). Characters that mean
 * "anything" to the database are made to mean only themselves. At most 5
 * words; words of one letter are ignored.
 */
export function searchWords(q: string): string[] {
  return q
    .slice(0, 100)
    .replace(/[*]/g, " ")
    .split(/\s+/)
    .filter((w) => [...w].length >= 2)
    .slice(0, 5)
    .map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
}

/** How many memories each month has, newest month first (dates are newest first). */
export function countByMonth(dates: string[]) {
  const months: { month: string; label: string; count: number }[] = [];
  for (const d of dates) {
    const month = d.slice(0, 7);
    const last = months[months.length - 1];
    if (last?.month === month) last.count++;
    else months.push({ month, label: monthLabel(d), count: 1 });
  }
  return months;
}
