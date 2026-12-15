import "server-only";
import type { MyFamily } from "@/lib/family";

// Photo links work for 10 minutes only (see CLAUDE.md), so a link that leaks
// stops working quickly. Pages ask for fresh links every time they load.
export const PHOTO_LINK_SECONDS = 600;

export type MemoryPhoto = { id: string; url: string; width: number | null; height: number | null };
export type MemoryChild = { id: string; name: string; birthdate: string };
export type Memory = {
  id: string;
  date: string;
  note: string;
  visibility: "private" | "family";
  authorId: string | null;
  photos: MemoryPhoto[];
  children: MemoryChild[];
  canEdit: boolean;
  // Only ever filled in for the owner and editors (the database hides it
  // from everyone else).
  location: { lat: number; lng: number } | null;
};

type Row = {
  id: string;
  memory_date: string;
  note: string | null;
  visibility: "private" | "family";
  author_id: string | null;
  photos: { id: string; storage_path: string; width: number | null; height: number | null; position: number }[];
  memory_children: { children: MemoryChild | MemoryChild[] | null }[];
  memory_locations?: { latitude: number; longitude: number } | { latitude: number; longitude: number }[] | null;
};

const SELECT =
  "id, memory_date, note, visibility, author_id, photos(id, storage_path, width, height, position), memory_children(children(id, name, birthdate)), memory_locations(latitude, longitude)";

// Owners change anything; editors only what they posted; viewers nothing.
// (The database enforces the same rule; this only decides which buttons show.)
export function canEditMemory(me: MyFamily, authorId: string | null) {
  return me.role === "owner" || (me.role === "editor" && authorId === me.userId);
}

/** Memories the signed-in person may see, newest first. */
export async function listMemories(me: MyFamily, limit = 20, photosEach = 1): Promise<Memory[]> {
  const { data } = await me.supabase
    .from("memories")
    .select(SELECT)
    .order("memory_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  return withLinks(me, (data ?? []) as Row[], photosEach);
}

/** One memory, or null if it doesn't exist or this person may not see it. */
export async function getMemory(me: MyFamily, id: string): Promise<Memory | null> {
  const { data } = await me.supabase.from("memories").select(SELECT).eq("id", id).maybeSingle();
  if (!data) return null;
  return (await withLinks(me, [data as Row], Infinity))[0];
}

async function withLinks(me: MyFamily, rows: Row[], photosEach: number): Promise<Memory[]> {
  const sorted = rows.map((r) => ({ ...r, photos: [...r.photos].sort((a, b) => a.position - b.position).slice(0, photosEach) }));
  const paths = sorted.flatMap((r) => r.photos.map((p) => p.storage_path));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await me.supabase.storage.from("photos").createSignedUrls(paths, PHOTO_LINK_SECONDS);
    // A photo whose upload never finished has no file, so no link: it's skipped.
    for (const s of data ?? []) if (s.path && s.signedUrl && !s.error) urls.set(s.path, s.signedUrl);
  }
  return sorted.map((r) => ({
    id: r.id,
    date: r.memory_date,
    note: r.note ?? "",
    visibility: r.visibility,
    authorId: r.author_id,
    canEdit: canEditMemory(me, r.author_id),
    location: place(r.memory_locations),
    photos: r.photos
      .filter((p) => urls.has(p.storage_path))
      .map((p) => ({ id: p.id, url: urls.get(p.storage_path)!, width: p.width, height: p.height })),
    children: r.memory_children
      .flatMap((mc) => (Array.isArray(mc.children) ? mc.children : mc.children ? [mc.children] : []))
      .sort((a, b) => a.birthdate.localeCompare(b.birthdate)),
  }));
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
