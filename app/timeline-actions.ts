"use server";
import { getMyFamily } from "@/lib/family";
import { listMemories, PAGE_SIZE, toTimeline } from "@/lib/memories";
import { cleanFilter, type TimelineItem } from "@/lib/timeline";

/** The next page of older memories, as the phone scrolls down. */
export async function olderMemories(offset: unknown, filter: unknown): Promise<TimelineItem[]> {
  const me = await getMyFamily();
  if (!me?.familyId) return [];
  if (typeof offset !== "number" || !Number.isInteger(offset) || offset < 0 || offset > 100_000) return [];
  // The database's rules decide which memories this person may see.
  return toTimeline(await listMemories(me, { offset, limit: PAGE_SIZE, ...cleanFilter(filter) }));
}
