import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

export type Role = "owner" | "editor" | "viewer";
export type Child = { id: string; name: string; birthdate: string };
export type MyFamily = {
  supabase: Awaited<ReturnType<typeof supabaseServer>>;
  userId: string;
  email: string;
  familyId: string | null;
  familyName: string | null;
  role: Role | null;
};

// The family's time zone, for "today" in age labels. Not personal: the app is
// hosted in this region anyway (vercel.json).
export const FAMILY_TIME_ZONE = process.env.FAMILY_TIME_ZONE || "Asia/Singapore";

/**
 * Who is signed in, and which family they belong to. Returns null when
 * nobody is signed in. The privacy rules in the database decide what the
 * person may see or change; this only helps the screen show the right things.
 */
export async function getMyFamily(): Promise<MyFamily | null> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;

  const { data: membership } = await supabase
    .from("family_members")
    .select("family_id, role, families(name)")
    .eq("user_id", claims.sub)
    .limit(1)
    // Next.js reuses identical requests within one page load. Membership can
    // change mid-load (joining through an invitation), so always ask afresh.
    .abortSignal(new AbortController().signal)
    .maybeSingle();

  const family = membership?.families as { name: string } | { name: string }[] | null | undefined;
  return {
    supabase,
    userId: claims.sub,
    email: (claims.email as string | undefined) ?? "",
    familyId: membership?.family_id ?? null,
    familyName: (Array.isArray(family) ? family[0]?.name : family?.name) ?? null,
    role: (membership?.role as Role | undefined) ?? null,
  };
}

export const canWrite = (role: Role | null) => role === "owner" || role === "editor";
