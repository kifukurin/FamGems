import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NavBar } from "../nav-bar";
import { getMyFamily } from "@/lib/family";
import { longDate } from "@/lib/memories";
import { InviteForm, MemberRow, PendingRow } from "./family-forms";

export default function FamilyPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-8">
      <Link href="/more" className="text-stone-500 underline">← More</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Family</h1>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        <Family />
      </Suspense>
    </main>
  );
}

async function Family() {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId || me.role !== "owner") redirect("/");

  const [{ data: people }, { data: invites }, { data: members }] = await Promise.all([
    me.supabase.rpc("family_people"),
    me.supabase
      .from("invitations")
      .select("id, email, role, expires_at, display_name")
      .is("accepted_at", null)
      .order("created_at", { ascending: false }),
    me.supabase.from("family_members").select("user_id, display_name"),
  ]);
  const names = new Map((members ?? []).map((m) => [m.user_id as string, (m.display_name as string | null) ?? ""]));

  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium text-stone-600">Invite someone</h2>
        <InviteForm />
      </section>

      {(invites ?? []).length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium text-stone-600">Invited</h2>
          <ul className="flex flex-col gap-3">
            {(invites ?? []).map((i) => {
              const expired = isPast(i.expires_at);
              return (
                <PendingRow key={i.email} id={i.id} email={i.email} role={i.role} name={i.display_name}
                  status={expired ? "Expired" : `Expires ${longDate(i.expires_at.slice(0, 10))}`} />
              );
            })}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium text-stone-600">Members</h2>
        <ul className="flex flex-col gap-3">
          {(people ?? []).map((p: { user_id: string; email: string; role: string }) => (
            <MemberRow key={p.user_id} userId={p.user_id} email={p.email} role={p.role} name={names.get(p.user_id) ?? ""}
              isMe={p.user_id === me.userId} />
          ))}
        </ul>
        <p className="text-sm text-stone-500">
          Names (like &ldquo;Grandma&rdquo;) are shown to everyone in the family next to their reactions; only you can change them, and only you see email addresses.
          Viewers see memories marked Family. Editors also see Private memories and places, and can post. You can switch someone between viewer and editor at any time.
          Removing someone ends their access straight away; memories they posted stay.
        </p>
      </section>
      <NavBar canPost />
    </>
  );
}

// Runs per request (after io() above), so reading the clock is fine here.
function isPast(iso: string) {
  return Date.parse(iso) <= Date.now();
}
