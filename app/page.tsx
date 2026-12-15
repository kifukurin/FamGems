import Image from "next/image";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { ageLabel, today } from "@/lib/age";
import { appName } from "@/lib/app-name";
import { canWrite, FAMILY_TIME_ZONE, getMyFamily, type Child } from "@/lib/family";
import { listMemories, longDate } from "@/lib/memories";
import { signOut } from "./actions";
import { ChildCard } from "./children/child-card";
import { AddChildForm } from "./children/child-form";

export default function Home() {
  return (
    <Suspense fallback={<main className="flex flex-1 items-center justify-center text-stone-400">…</main>}>
      <HomeContent />
    </Suspense>
  );
}

// Reads the login from cookies and today's date, so it runs per request
// (never cached). io() tells Next.js that, before anything reads the clock.
async function HomeContent() {
  await io();
  let me = await getMyFamily();
  if (!me) return <Welcome />;

  // First sign-in after being invited: join the family now. (The database
  // checks the invitation is for this email, unused and not expired.)
  // Always look again afterwards: right after signing in, two requests can
  // arrive together, and only the first one gets to use the invitation.
  if (!me.familyId) {
    await me.supabase.rpc("accept_invitation");
    me = (await getMyFamily()) ?? me;
  }

  if (!me.familyId) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-8 py-16 text-center">
        <p className="max-w-xs text-lg text-stone-600">
          You&apos;re signed in as <strong>{me.email}</strong>, but you&apos;re not part of a family yet.
        </p>
        <SignOut />
      </main>
    );
  }

  const { data } = await me.supabase
    .from("children")
    .select("id, name, birthdate")
    .order("birthdate", { ascending: true });
  const children = (data ?? []) as Child[];
  const memories = await listMemories(me, 20);
  const on = today(FAMILY_TIME_ZONE);
  const editable = canWrite(me.role);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 py-10">
      <header className="flex items-center gap-3">
        <Image src="/icon-192.png" alt="" width={48} height={48} className="rounded-2xl" priority />
        <h1 className="flex-1 text-2xl font-semibold tracking-tight">{me.familyName ?? appName}</h1>
        {me.role === "owner" && (
          <Link href="/family" className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-stone-700">Family</Link>
        )}
      </header>

      {editable && (
        <Link href="/memories/new" className="rounded-xl bg-stone-800 px-6 py-4 text-center text-lg font-medium text-white">
          Post a memory
        </Link>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium text-stone-600">Recent memories</h2>
        {memories.length === 0 && <p className="text-stone-500">No memories yet.</p>}
        <ul className="flex flex-col gap-3">
          {memories.map((m) => (
            <li key={m.id}>
              <Link href={`/memories/${m.id}`} className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm">
                {m.photos[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private, short-lived links
                  <img src={m.photos[0].url} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-xl bg-stone-200 object-cover" />
                ) : (
                  <span className="h-20 w-20 shrink-0 rounded-xl bg-stone-100" />
                )}
                <span className="flex min-w-0 flex-col justify-center gap-1">
                  <span className="font-medium">
                    {longDate(m.date)}
                    {m.visibility === "private" && <span className="ml-2 text-sm font-normal text-stone-500">🔒 Private</span>}
                  </span>
                  {m.note && <span className="line-clamp-2 text-stone-600">{m.note}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium text-stone-600">Our children</h2>
        {children.length === 0 && (
          <p className="text-stone-500">
            {editable ? "Add your children to see their ages on every memory." : "No children added yet."}
          </p>
        )}
        <ul className="flex flex-col gap-3">
          {children.map((child) => (
            <ChildCard key={child.id} child={child} age={ageLabel(child.birthdate, on)} canEdit={editable} />
          ))}
        </ul>
        {editable && <AddChildForm />}
      </section>

      <footer className="mt-auto flex flex-col items-center gap-2 pt-8 text-sm text-stone-500">
        <p>Signed in as {me.email}</p>
        <SignOut />
      </footer>
    </main>
  );
}

function Welcome() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-8 py-16 text-center">
      <Image src="/icon-192.png" alt="" width={96} height={96} className="rounded-3xl shadow-sm" priority />
      <h1 className="text-3xl font-semibold tracking-tight">{appName}</h1>
      <p className="max-w-xs text-lg leading-7 text-stone-600">
        A private home for our family&apos;s photos and memories.
      </p>
      <Link href="/login" className="rounded-xl bg-stone-800 px-6 py-3 text-lg font-medium text-white">
        Sign in
      </Link>
    </main>
  );
}

function SignOut() {
  return (
    <form action={signOut}>
      <button className="text-stone-500 underline">Sign out</button>
    </form>
  );
}
