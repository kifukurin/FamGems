"use server";
import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { canWrite, getMyFamily } from "@/lib/family";
import { checkMemoryInput, isUuid, MAX_PHOTOS } from "@/lib/memory-input";

export type SaveResult =
  | { error: string }
  | { id: string; uploads: { photoId: string; path: string; previewPath: string | null }[] };

// A photo's files: the photo itself and, if it has one, its small preview.
type PhotoFiles = { storage_path: string; thumb_path: string | null };
const filesOf = (photos: PhotoFiles[]) =>
  photos.flatMap((p) => (p.thumb_path ? [p.storage_path, p.thumb_path] : [p.storage_path]));

// Every action checks who is signed in. The database's privacy rules check
// again (owners change anything, editors only their own memories, viewers
// nothing), so a request sent without these screens can't do more.
async function writer() {
  const me = await getMyFamily();
  if (!me?.familyId || !canWrite(me.role)) return null;
  return me;
}

/**
 * Posts a new memory or saves changes to one. Photos are NOT sent here:
 * this creates a database row for each new photo and returns where its file
 * should go. The phone then uploads the (already location-free) files
 * straight to storage, whose rules only accept a file that has such a row.
 */
export async function saveMemory(raw: unknown): Promise<SaveResult> {
  const me = await writer();
  if (!me) return { error: "Only the owner or an editor can post memories." };
  const input = checkMemoryInput(raw, new Date().getUTCFullYear());
  if (typeof input === "string") return { error: input };
  const db = me.supabase;
  const fields = { memory_date: input.date, note: input.note || null, visibility: input.visibility };

  let id: string;
  let keptPhotos = 0;
  let nextPosition = 0;
  if (!input.id) {
    if (!input.note && input.newPhotos.length === 0) return { error: "Add a photo or write a note." };
    const { data, error } = await db
      .from("memories")
      .insert({ ...fields, family_id: me.familyId, author_id: me.userId })
      .select("id")
      .single();
    if (error || !data) return { error: "Couldn't save. Please try again." };
    id = data.id;
  } else {
    id = input.id;
    const { data: existing } = await db.from("photos").select("id, storage_path, thumb_path, position").eq("memory_id", id);
    nextPosition = Math.max(-1, ...(existing ?? []).map((p) => p.position)) + 1;
    const removing = (existing ?? []).filter((p) => input.removePhotoIds.includes(p.id));
    keptPhotos = (existing ?? []).length - removing.length;
    if (!input.note && keptPhotos + input.newPhotos.length === 0) return { error: "Add a photo or write a note." };
    if (keptPhotos + input.newPhotos.length > MAX_PHOTOS) return { error: `Up to ${MAX_PHOTOS} photos per memory.` };

    const { data, error } = await db.from("memories").update(fields).eq("id", id).select("id");
    if (error || !data?.length) return { error: "You can't change this memory." };

    if (removing.length) {
      // File first, then its row: the storage rules look at the row.
      const { error: rmError } = await db.storage.from("photos").remove(filesOf(removing));
      if (rmError) return { error: "Couldn't remove a photo. Please try again." };
      await db.from("photos").delete().eq("memory_id", id).in("id", removing.map((p) => p.id));
    }
  }

  // Which children are in it: drop the unticked, add the newly ticked.
  const untag = db.from("memory_children").delete().eq("memory_id", id);
  await (input.childIds.length ? untag.not("child_id", "in", `(${input.childIds.join(",")})`) : untag);
  if (input.childIds.length) {
    const { error } = await db
      .from("memory_children")
      .upsert(input.childIds.map((child_id) => ({ memory_id: id, child_id })), { ignoreDuplicates: true });
    if (error) return { error: "Couldn't tag the children. Please try again." };
  }

  // Where it happened. Kept apart from the memory: only the owner and
  // editors can ever see it (the database's rules make sure of that).
  if (input.location === null) {
    await db.from("memory_locations").delete().eq("memory_id", id);
  } else if (input.location) {
    const { error } = await db
      .from("memory_locations")
      .upsert({ memory_id: id, latitude: input.location.lat, longitude: input.location.lng });
    if (error) return { error: "Couldn't save the location. Please try again." };
  }

  const uploads: { photoId: string; path: string; previewPath: string | null }[] = [];
  if (input.newPhotos.length) {
    const rows = input.newPhotos.map((p, i) => {
      const name = randomUUID();
      return {
        memory_id: id,
        storage_path: `${me.familyId}/${id}/${name}.jpg`,
        thumb_path: p.previewBytes ? `${me.familyId}/${id}/${name}-preview.jpg` : null,
        width: p.width,
        height: p.height,
        bytes: p.bytes,
        taken_at: p.takenAt,
        position: nextPosition + i, // after the photos already there, in the order picked
      };
    });
    const { data, error } = await db.from("photos").insert(rows).select("id, storage_path");
    if (error || !data) return { error: "Couldn't save the photos. Please try again." };
    const byPath = new Map(data.map((d) => [d.storage_path, d.id]));
    for (const r of rows) {
      uploads.push({ photoId: byPath.get(r.storage_path)!, path: r.storage_path, previewPath: r.thumb_path });
    }
  }

  refresh();
  return { id, uploads };
}

/** Removes photo rows whose file never finished uploading. */
export async function discardPhotos(memoryId: unknown, photoIds: unknown): Promise<void> {
  const me = await writer();
  if (!me || !isUuid(memoryId) || !Array.isArray(photoIds) || !photoIds.every(isUuid)) return;
  const { data } = await me.supabase.from("photos").select("storage_path, thumb_path").eq("memory_id", memoryId).in("id", photoIds);
  if (data?.length) await me.supabase.storage.from("photos").remove(filesOf(data));
  await me.supabase.from("photos").delete().eq("memory_id", memoryId).in("id", photoIds);
}

/** Deletes a memory and its photo files straight away. */
export async function deleteMemory(formData: FormData): Promise<void> {
  const me = await writer();
  const id = formData.get("id");
  if (!me || !isUuid(id)) return;
  const db = me.supabase;

  // Only go ahead if this person may delete it (the database decides).
  const { data: memory } = await db.from("memories").select("id, author_id").eq("id", id).maybeSingle();
  if (!memory || !(me.role === "owner" || memory.author_id === me.userId)) return;

  const { data: photos } = await db.from("photos").select("storage_path, thumb_path").eq("memory_id", id);
  if (photos?.length) {
    const { error } = await db.storage.from("photos").remove(filesOf(photos));
    if (error) return;
  }
  await db.from("memories").delete().eq("id", id);
  redirect("/");
}
