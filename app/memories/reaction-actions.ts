"use server";
import { refresh } from "next/cache";
import { getMyFamily } from "@/lib/family";
import { isUuid } from "@/lib/memory-input";
import { isReaction } from "@/lib/reactions";

/**
 * Adds or takes back the signed-in person's reaction on a memory. Anyone in
 * the family may react, viewers included. The database checks they can see
 * the memory, and always records the reaction as theirs.
 */
export async function setReaction(memoryId: unknown, emoji: unknown, on: unknown): Promise<{ ok: boolean }> {
  if (!isUuid(memoryId) || !isReaction(emoji) || typeof on !== "boolean") return { ok: false };
  const me = await getMyFamily();
  if (!me?.familyId) return { ok: false };
  const db = me.supabase.from("memory_reactions");
  const { error } = on
    ? await db.insert({ memory_id: memoryId, emoji })
    : await db.delete().eq("memory_id", memoryId).eq("emoji", emoji).eq("user_id", me.userId);
  // Already there (e.g. tapped twice quickly on two phones) counts as done.
  const ok = !error || error.code === "23505";
  refresh();
  return { ok };
}
