"use server";
import { headers } from "next/headers";
import { refresh } from "next/cache";
import { appName } from "@/lib/app-name";
import { getMyFamily } from "@/lib/family";
import { invitationEmail } from "@/lib/invitation-email";
import { isUuid } from "@/lib/memory-input";
import { longDate } from "@/lib/memories";
import { cleanName } from "@/lib/names";
import { sendEmail } from "@/lib/send-email";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type FamilyState = { error?: string; message?: string; ok?: number };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOT_SET_UP = "Inviting isn't set up yet: the app's settings are missing a key. (See docs/KEYS.md.)";

// Only the owner may use these. The database checks again: its rules only
// let the owner add or cancel invitations and remove members.
async function owner() {
  const me = await getMyFamily();
  if (!me?.familyId || me.role !== "owner") return null;
  return me;
}

// The app's own address (e.g. https://example.app), for the invitation email.
async function appUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

type Me = NonNullable<Awaited<ReturnType<typeof owner>>>;

// Creates (or renews) the invitation, makes sure the account exists, and
// sends our own email. Supabase itself sends nothing.
async function invite(me: Me, email: string, role: "viewer" | "editor", name: string | null): Promise<FamilyState> {
  const admin = supabaseAdmin();
  if (!admin) return { error: NOT_SET_UP };

  const { data: people } = await me.supabase.rpc("family_people");
  if ((people ?? []).some((p: { email: string }) => p.email === email)) {
    return { error: "That person is already in the family." };
  }

  // One invitation per email: replace any older unused one (fresh 7 days).
  await me.supabase.from("invitations").delete().eq("email", email).is("accepted_at", null);
  const { data: inv, error } = await me.supabase
    .from("invitations")
    .insert({ family_id: me.familyId, email, role, invited_by: me.userId, display_name: name })
    .select("expires_at")
    .single();
  if (error || !inv) return { error: "Couldn't save the invitation. Please try again." };

  // The account must exist so they can ask for a code (public sign-up is off).
  const { error: createError } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (createError && createError.status !== 422) {
    return { error: "Couldn't create their account. Please try again." };
  }

  const sent = await sendEmail(email, invitationEmail({
    appName,
    familyName: me.familyName ?? appName,
    role,
    appUrl: await appUrl(),
    email,
    expiresOn: longDate(inv.expires_at.slice(0, 10)),
  }));
  refresh();
  if (!sent) return { error: "The invitation is saved, but the email couldn't be sent. Tap “Send again” to retry." };
  return { ok: Date.now(), message: `Invitation sent to ${email}.` };
}

export async function inviteMember(_prev: FamilyState, formData: FormData): Promise<FamilyState> {
  const me = await owner();
  if (!me) return { error: "Only the owner can invite people." };
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = formData.get("role") === "editor" ? "editor" : formData.get("role") === "viewer" ? "viewer" : null;
  if (!EMAIL.test(email) || email.length > 254) return { error: "Please enter a valid email address." };
  if (!role) return { error: "Please choose viewer or editor." };
  const name = cleanName(formData.get("name"));
  if (name && typeof name === "object") return { error: name.error };
  return invite(me, email, role, name);
}

export async function resendInvitation(_prev: FamilyState, formData: FormData): Promise<FamilyState> {
  const me = await owner();
  const id = formData.get("id");
  if (!me || !isUuid(id)) return { error: "Only the owner can invite people." };
  const { data } = await me.supabase.from("invitations").select("email, role, display_name").eq("id", id).is("accepted_at", null).maybeSingle();
  if (!data) return { error: "That invitation no longer exists." };
  return invite(me, data.email, data.role, data.display_name);
}

export async function cancelInvitation(formData: FormData): Promise<void> {
  const me = await owner();
  const id = formData.get("id");
  if (!me || !isUuid(id)) return;
  const { data } = await me.supabase.from("invitations").delete().eq("id", id).is("accepted_at", null).select("email");
  const email = data?.[0]?.email;
  const admin = supabaseAdmin();
  if (email && admin) {
    const { data: userId } = await admin.rpc("account_id_for_email", { e: email });
    if (userId) await deleteAccountIfUnused(admin, userId);
  }
  refresh();
}

export async function removeMember(formData: FormData): Promise<void> {
  const me = await owner();
  const userId = formData.get("userId");
  if (!me || !isUuid(userId) || userId === me.userId) return;
  // Access ends at once: the database's rules check membership on every request.
  const { data } = await me.supabase
    .from("family_members").delete().eq("family_id", me.familyId).eq("user_id", userId).select("user_id");
  const admin = supabaseAdmin();
  if (data?.length && admin) await deleteAccountIfUnused(admin, userId);
  refresh();
}

export async function changeRole(_prev: FamilyState, formData: FormData): Promise<FamilyState> {
  const me = await owner();
  const userId = formData.get("userId");
  const role = formData.get("role") === "editor" ? "editor" : formData.get("role") === "viewer" ? "viewer" : null;
  if (!me) return { error: "Only the owner can change access." };
  if (!isUuid(userId) || userId === me.userId || !role) return { error: "That change isn't possible." };
  // Only viewers and editors are switched here; owners stay owners. The
  // database checks again: only the owner may change roles.
  const { data, error } = await me.supabase
    .from("family_members").update({ role })
    .eq("family_id", me.familyId).eq("user_id", userId).in("role", ["viewer", "editor"])
    .select("user_id");
  if (error || !data?.length) return { error: "Couldn't change their access. Please try again." };
  refresh();
  return { ok: Date.now(), message: role === "editor" ? "They're now an editor." : "They're now a viewer." };
}

// Gives a member a name ("Grandma"), shown to the family next to their
// reactions. Empty removes it. The database checks again: only the owner
// may change member rows.
export async function renameMember(_prev: FamilyState, formData: FormData): Promise<FamilyState> {
  const me = await owner();
  const userId = formData.get("userId");
  if (!me) return { error: "Only the owner can change names." };
  if (!isUuid(userId)) return { error: "That change isn't possible." };
  const name = cleanName(formData.get("name"));
  if (name && typeof name === "object") return { error: name.error };
  const { data, error } = await me.supabase
    .from("family_members").update({ display_name: name })
    .eq("family_id", me.familyId).eq("user_id", userId).select("user_id");
  if (error || !data?.length) return { error: "Couldn't save the name. Please try again." };
  refresh();
  return { ok: Date.now(), message: name ? "Name saved." : "Name removed." };
}

// An account that belongs to no family and has no pending invitation is
// deleted, so it can't even ask for a login code. (Memories an editor posted
// stay with the family.)
async function deleteAccountIfUnused(admin: NonNullable<ReturnType<typeof supabaseAdmin>>, userId: string) {
  const { count: families } = await admin
    .from("family_members").select("user_id", { count: "exact", head: true }).eq("user_id", userId);
  if (families !== 0) return;
  const { data: user } = await admin.auth.admin.getUserById(userId);
  const email = user?.user?.email?.toLowerCase();
  if (!email) return;
  const { count: pending } = await admin
    .from("invitations").select("id", { count: "exact", head: true })
    .eq("email", email).is("accepted_at", null).gt("expires_at", new Date().toISOString());
  if (pending !== 0) return;
  await admin.auth.admin.deleteUser(userId);
}
