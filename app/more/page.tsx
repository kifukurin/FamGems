import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { canWrite, getMyFamily } from "@/lib/family";
import { signOut } from "../actions";
import { NavBar } from "../nav-bar";

export const metadata = { title: "More" };

export default function MorePage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-10">
      <h1 className="text-2xl font-semibold tracking-tight">More</h1>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        <More />
      </Suspense>
    </main>
  );
}

// Reads the login, so it runs per request (never cached).
async function More() {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId) redirect("/");
  const editable = canWrite(me.role);
  const links = [
    { href: "/children", emoji: "🧒", label: "Children", note: "Names and birthdays, for ages" },
    ...(editable ? [{ href: "/reminders", emoji: "⏰", label: "Reminders", note: "A daily nudge to post" }] : []),
    ...(me.role === "owner" ? [{ href: "/family", emoji: "👪", label: "Family", note: "Invite, name and remove people" }] : []),
    { href: "/background", emoji: "🎨", label: "Background", note: "Choose your colours" },
  ];
  return (
    <>
      <ul className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm">
        {links.map((l) => (
          <li key={l.href} className="border-b border-soft last:border-0">
            <Link href={l.href} className="flex items-center gap-4 px-5 py-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-soft text-2xl" aria-hidden>{l.emoji}</span>
              <span className="flex flex-1 flex-col">
                <span className="text-lg font-medium">{l.label}</span>
                <span className="text-sm text-stone-500">{l.note}</span>
              </span>
              <span aria-hidden className="text-2xl text-stone-300">›</span>
            </Link>
          </li>
        ))}
      </ul>
      <section className="flex flex-col items-center gap-2 pt-4 text-sm text-stone-500">
        <p>Signed in as {me.email}</p>
        <form action={signOut}>
          <button className="rounded-full border border-stone-300 bg-white px-5 py-2 text-stone-700">Sign out</button>
        </form>
      </section>
      <NavBar canPost={editable} />
    </>
  );
}
