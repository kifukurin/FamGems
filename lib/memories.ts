import "server-only";
import { ageLabel } from "@/lib/age";
import type { MyFamily } from "@/lib/family";
import { earlierDates } from "@/lib/on-this-day";
import { countReactions, type ReactionCount } from "@/lib/reactions";
import { uploaded, watchLink } from "@/lib/video-store";
import { monthAfter, searchWords, type TimelineFilter, type TimelineItem } from "@/lib/timeline";

// Photo links work for 10 minutes only (see CLAUDE.md), so a link that leaks
// stops working quickly. Pages ask for fresh links every time they load.
export const PHOTO_LINK_SECONDS = 600;

// A photo or video. url: the photo or video itself (empty on lists, where
// only previews are shown). small: its preview picture, or the photo itself
// for photos posted before previews existed; empty for a video without one.
export type MemoryPhoto = {
  id: string; kind: "photo" | "video"; url: string; small: string;
  width: number | null; height: number | null; durationMs: number | null;
};
export type VoiceNote = { id: string; url: string; durationMs: number };
export type MemoryChild = { id: string; name: string; birthdate: string };
export type Memory = {
  id: string;
  date: string;
  note: string;
  visibility: "private" | "family";
  authorId: string | null;
  photos: MemoryPhoto[];
  voice: VoiceNote | null; // on lists: url is empty, it only says there is one
  children: MemoryChild[];
  canEdit: boolean;
  // Only ever filled in for the owner and editors (the database hides it
  // from everyone else).
  location: { lat: number; lng: number } | null;
  // Every reaction, with how many people chose it and whether you did.
  reactions: ReactionCount[];
};

type Row = {
  id: string;
  memory_date: string;
  note: string | null;
  visibility: "private" | "family";
  author_id: string | null;
  photos: {
    id: string; storage_path: string; thumb_path: string | null; width: number | null; height: number | null;
    position: number; kind?: "photo" | "video" | "voice"; duration_ms?: number | null;
  }[];
  memory_children: { children: MemoryChild | MemoryChild[] | null }[];
  memory_locations?: { latitude: number; longitude: number } | { latitude: number; longitude: number }[] | null;
  memory_reactions?: { emoji: string; user_id: string }[] | null;
};

const SELECT =
  "id, memory_date, note, visibility, author_id, photos(id, storage_path, thumb_path, width, height, position, kind, duration_ms), memory_children(children(id, name, birthdate)), memory_locations(latitude, longitude), memory_reactions(emoji, user_id)";

// Owners change anything; editors only what they posted; viewers nothing.
// (The database enforces the same rule; this only decides which buttons show.)
export function canEditMemory(me: MyFamily, authorId: string | null) {
  return me.role === "owner" || (me.role === "editor" && authorId === me.userId);
}

export const PAGE_SIZE = 20;

/**
 * Memories the signed-in person may see, newest first, a page at a time.
 * Filters: only one child's memories; only from a month back; only notes
 * with every word searched for. (The database's rules decide which
 * memories each person may see at all, so search finds nothing more.)
 */
export async function listMemories(
  me: MyFamily,
  { offset = 0, limit = PAGE_SIZE, childId, month, q }: { offset?: number; limit?: number } & TimelineFilter = {},
): Promise<Memory[]> {
  // "only:" is a second, filtering link to the children, so the memory
  // still lists all of its children (for their ages), not just this one.
  let query = me.supabase
    .from("memories")
    .select(childId ? `${SELECT}, only:memory_children!inner(child_id)` : SELECT);
  if (childId) query = query.eq("only.child_id", childId);
  if (month) query = query.lt("memory_date", monthAfter(month));
  for (const w of q ? searchWords(q) : []) query = query.ilike("note", w);
  const { data } = await query
    .order("memory_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  return withLinks(me, (data ?? []) as unknown as Row[], false);
}

/**
 * The date of every memory this person may see (or one child's), newest
 * first, for the month slider beside the timeline. Only dates: a few
 * bytes each, fetched 1,000 at a time.
 */
export async function listDates(me: MyFamily, childId?: string): Promise<string[]> {
  const dates: string[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    let query = me.supabase.from("memories").select(childId ? "memory_date, only:memory_children!inner(child_id)" : "memory_date");
    if (childId) query = query.eq("only.child_id", childId);
    const { data } = await query.order("memory_date", { ascending: false }).order("id").range(from, from + 999);
    const rows = (data ?? []) as unknown as { memory_date: string }[];
    dates.push(...rows.map((r) => r.memory_date));
    if (rows.length < 1000) break;
  }
  return dates;
}

/**
 * "On this day": memories from today's date in earlier years, newest first.
 * (The database's rules decide which of them this person may see.)
 */
export async function listOnThisDay(me: MyFamily, today: string): Promise<Memory[]> {
  const { data } = await me.supabase
    .from("memories")
    .select(SELECT)
    .in("memory_date", earlierDates(today))
    .order("memory_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(10);
  return withLinks(me, (data ?? []) as unknown as Row[], false);
}

/** One memory, or null if it doesn't exist or this person may not see it. */
export async function getMemory(me: MyFamily, id: string): Promise<Memory | null> {
  const [{ data }, { data: members }] = await Promise.all([
    me.supabase.from("memories").select(SELECT).eq("id", id).maybeSingle(),
    // Names the owner gave family members, to say who reacted.
    me.supabase.from("family_members").select("user_id, display_name"),
  ]);
  if (!data) return null;
  const names = new Map((members ?? []).map((m) => [m.user_id as string, m.display_name as string | null]));
  return (await withLinks(me, [data as Row], true, names))[0];
}

// whole: one memory's page (every photo, video and voice note, ready to
// open). Otherwise a list: only the first photo or video's preview.
async function withLinks(
  me: MyFamily, rows: Row[], whole: boolean, names?: Map<string, string | null>,
): Promise<Memory[]> {
  const sorted = rows.map((r) => {
    const all = [...r.photos].sort((a, b) => a.position - b.position);
    const shown = all.filter((p) => p.kind !== "voice");
    return { ...r, shown: whole ? shown : shown.slice(0, 1), voiceRow: all.find((p) => p.kind === "voice") ?? null };
  });
  // Links from the photos bucket: each photo and preview, and (on a memory's
  // page) the voice note. A file whose upload never finished has no link:
  // such a photo or voice note is skipped, and a missing preview falls back
  // to the photo itself.
  const paths = sorted.flatMap((r) => [
    ...r.shown.flatMap((p) => [...(p.kind === "video" ? [] : [p.storage_path]), ...(p.thumb_path ? [p.thumb_path] : [])]),
    ...(whole && r.voiceRow ? [r.voiceRow.storage_path] : []),
  ]);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await me.supabase.storage.from("photos").createSignedUrls(paths, PHOTO_LINK_SECONDS);
    for (const s of data ?? []) if (s.path && s.signedUrl && !s.error) urls.set(s.path, s.signedUrl);
  }
  // Videos (a memory's page only): links to watch the ones fully uploaded.
  // These rows came through the database's rules, so this person may see them.
  const videos = whole ? sorted.flatMap((r) => r.shown.filter((p) => p.kind === "video").map((p) => p.storage_path)) : [];
  const ready = videos.length ? await uploaded(videos) : new Set<string>();
  for (const key of ready) {
    const link = await watchLink(key);
    if (link) urls.set(key, link);
  }

  return sorted.map((r) => ({
    id: r.id,
    date: r.memory_date,
    note: r.note ?? "",
    visibility: r.visibility,
    authorId: r.author_id,
    canEdit: canEditMemory(me, r.author_id),
    location: place(r.memory_locations),
    reactions: countReactions(r.memory_reactions ?? [], me.userId, names),
    photos: r.shown
      .filter((p) => (p.kind === "video" ? !whole || urls.has(p.storage_path) : urls.has(p.storage_path)))
      .map((p) => {
        const url = urls.get(p.storage_path) ?? "";
        const small = (p.thumb_path && urls.get(p.thumb_path)) || (p.kind === "video" ? "" : url);
        return {
          id: p.id, kind: p.kind === "video" ? "video" : "photo", url, small,
          width: p.width, height: p.height, durationMs: p.duration_ms ?? null,
        } as MemoryPhoto;
      }),
    voice: r.voiceRow && (!whole || urls.has(r.voiceRow.storage_path))
      ? { id: r.voiceRow.id, url: urls.get(r.voiceRow.storage_path) ?? "", durationMs: r.voiceRow.duration_ms ?? 0 }
      : null,
    children: r.memory_children
      .flatMap((mc) => (Array.isArray(mc.children) ? mc.children : mc.children ? [mc.children] : []))
      .sort((a, b) => a.birthdate.localeCompare(b.birthdate)),
  }));
}

/**
 * A fresh link to one video or voice note, for when a 10-minute link runs
 * out mid-way. The row is looked up as the signed-in person, so the
 * database's rules decide; anyone else gets null.
 */
export async function freshMediaLink(me: MyFamily, photoId: string): Promise<string | null> {
  const { data } = await me.supabase.from("photos").select("storage_path, kind").eq("id", photoId).maybeSingle();
  if (!data) return null;
  if (data.kind === "video") return watchLink(data.storage_path);
  if (data.kind !== "voice") return null;
  const { data: link } = await me.supabase.storage.from("photos").createSignedUrl(data.storage_path, PHOTO_LINK_SECONDS);
  return link?.signedUrl ?? null;
}

function place(l: Row["memory_locations"]) {
  const one = Array.isArray(l) ? l[0] : l;
  return one ? { lat: one.latitude, lng: one.longitude } : null;
}

/** "9 March 2024" */
export function longDate(isoDate: string) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });
}

/** What the timeline shows for each memory (see lib/timeline.ts). */
export function toTimeline(memories: Memory[]): TimelineItem[] {
  return memories.map((m) => ({
    id: m.id,
    date: m.date,
    note: m.note,
    visibility: m.visibility,
    picture: m.photos[0]?.small || null,
    video: m.photos[0]?.kind === "video",
    voice: m.voice !== null,
    ages: m.children.map((c) => ({ name: c.name, age: ageLabel(c.birthdate, m.date) })),
    reactions: m.reactions.filter((r) => r.count > 0).map(({ emoji, count }) => ({ emoji, count })),
  }));
}
