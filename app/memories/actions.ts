"use server";
import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { canWrite, getMyFamily } from "@/lib/family";
import { checkMemoryInput, countError, isUuid, VIDEO_TYPES, VOICE_TYPES } from "@/lib/memory-input";
import { freshMediaLink } from "@/lib/memories";
import { removeVideos, uploadLink, videosReady } from "@/lib/video-store";

// Where the phone uploads each new file, in the order it sent them.
// videoUrl: for videos only, a 10-minute link to the private video bucket.
export type Upload = { photoId: string; kind: string; path: string; previewPath: string | null; videoUrl: string | null };
export type SaveResult = { error: string } | { id: string; uploads: Upload[] };

// The files of photos, videos and voice notes: in the "photos" storage bucket
// go photo and voice files and every preview; video files live in the video
// bucket (lib/video-store.ts).
type PhotoFiles = { storage_path: string; thumb_path: string | null; kind?: string };
const filesOf = (photos: PhotoFiles[]) =>
  photos.flatMap((p) => [...(p.kind === "video" ? [] : [p.storage_path]), ...(p.thumb_path ? [p.thumb_path] : [])]);
const videoKeys = (photos: PhotoFiles[]) => photos.filter((p) => p.kind === "video").map((p) => p.storage_path);

/**
 * Removes photos, videos and voice notes: bucket files first (the storage
 * rules look at the rows), then the rows, then the video files of the rows
 * the database actually let this person remove.
 */
async function removeMedia(db: NonNullable<Awaited<ReturnType<typeof writer>>>["supabase"], memoryId: string, photos: (PhotoFiles & { id: string })[]) {
  if (!photos.length) return true;
  const files = filesOf(photos);
  if (files.length) {
    const { error } = await db.storage.from("photos").remove(files);
    if (error) return false;
  }
  const { data: gone } = await db.from("photos").delete().eq("memory_id", memoryId)
    .in("id", photos.map((p) => p.id)).select("storage_path, thumb_path, kind");
  return removeVideos(videoKeys(gone ?? []));
}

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

  if (input.newPhotos.some((p) => p.kind === "video") && !videosReady()) {
    return { error: "Videos aren't switched on yet. Please post photos for now." };
  }

  let id: string;
  let kept = 0;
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
    const { data: existing } = await db.from("photos").select("id, storage_path, thumb_path, position, kind").eq("memory_id", id);
    nextPosition = Math.max(-1, ...(existing ?? []).map((p) => p.position)) + 1;
    const removing = (existing ?? []).filter((p) => input.removePhotoIds.includes(p.id));
    const staying = (existing ?? []).filter((p) => !input.removePhotoIds.includes(p.id));
    kept = staying.length;
    if (!input.note && kept + input.newPhotos.length === 0) return { error: "Add a photo or write a note." };
    const tooMany = countError([...staying.map((p) => p.kind), ...input.newPhotos.map((p) => p.kind)]);
    if (tooMany) return { error: tooMany };

    const { data, error } = await db.from("memories").update(fields).eq("id", id).select("id");
    if (error || !data?.length) return { error: "You can't change this memory." };

    if (!(await removeMedia(db, id, removing))) return { error: "Couldn't remove a photo. Please try again." };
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

  const uploads: Upload[] = [];
  if (input.newPhotos.length) {
    const rows = input.newPhotos.map((p, i) => {
      const name = randomUUID();
      const ext = p.kind === "photo" ? "jpg"
        : p.kind === "video" ? VIDEO_TYPES[p.type as keyof typeof VIDEO_TYPES] : VOICE_TYPES[p.type as keyof typeof VOICE_TYPES];
      return {
        memory_id: id,
        kind: p.kind,
        storage_path: `${me.familyId}/${id}/${name}.${ext}`,
        thumb_path: p.previewBytes ? `${me.familyId}/${id}/${name}-preview.jpg` : null,
        width: p.width,
        height: p.height,
        bytes: p.bytes,
        taken_at: p.takenAt,
        duration_ms: p.durationMs,
        position: nextPosition + i, // after the ones already there, in the order picked
      };
    });
    // The database's rules decide whether this person may add them here.
    const { data, error } = await db.from("photos").insert(rows).select("id, storage_path");
    if (error || !data) return { error: "Couldn't save the photos. Please try again." };
    const byPath = new Map(data.map((d) => [d.storage_path, d.id]));
    for (const [i, r] of rows.entries()) {
      const p = input.newPhotos[i];
      const videoUrl = r.kind === "video" ? await uploadLink(r.storage_path, p.type, p.bytes) : null;
      uploads.push({ photoId: byPath.get(r.storage_path)!, kind: r.kind, path: r.storage_path, previewPath: r.thumb_path, videoUrl });
    }
  }

  refresh();
  return { id, uploads };
}

/** Removes photos, videos or voice notes whose file never finished uploading. */
export async function discardPhotos(memoryId: unknown, photoIds: unknown): Promise<void> {
  const me = await writer();
  if (!me || !isUuid(memoryId) || !Array.isArray(photoIds) || !photoIds.every(isUuid)) return;
  const { data } = await me.supabase.from("photos").select("id, storage_path, thumb_path, kind").eq("memory_id", memoryId).in("id", photoIds);
  await removeMedia(me.supabase, memoryId, data ?? []);
}

/** Deletes a memory and its photo, video and voice files straight away. */
export async function deleteMemory(formData: FormData): Promise<void> {
  const me = await writer();
  const id = formData.get("id");
  if (!me || !isUuid(id)) return;
  const db = me.supabase;

  // Only go ahead if this person may delete it (the database decides).
  const { data: memory } = await db.from("memories").select("id, author_id").eq("id", id).maybeSingle();
  if (!memory || !(me.role === "owner" || memory.author_id === me.userId)) return;

  const { data: photos } = await db.from("photos").select("storage_path, thumb_path, kind").eq("memory_id", id);
  const files = filesOf(photos ?? []);
  if (files.length) {
    const { error } = await db.storage.from("photos").remove(files);
    if (error) return;
  }
  const { data: gone } = await db.from("memories").delete().eq("id", id).select("id");
  if (gone?.length) await removeVideos(videoKeys(photos ?? []));
  redirect("/");
}

/**
 * A fresh 10-minute link to a video or voice note, when the one on the page
 * has run out. The database's rules decide: anyone who may not see it gets
 * nothing.
 */
export async function mediaLink(photoId: unknown): Promise<string | null> {
  const me = await getMyFamily();
  if (!me?.familyId || !isUuid(photoId)) return null;
  return freshMediaLink(me, photoId);
}
