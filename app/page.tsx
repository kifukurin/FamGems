import Image from "next/image";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { appName } from "@/lib/app-name";
import { canWrite, getMyFamily, type Child } from "@/lib/family";
import { listMemories, PAGE_SIZE, toTimeline } from "@/lib/memories";
import { isUuid } from "@/lib/memory-input";
import { signOut } from "./actions";
import { Timeline } from "./timeline";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<main className="flex flex-1 items-center justify-center text-stone-400">…</main>}>
      <HomeContent searchParams={searchParams} />
    </Suspense>
  );
}

// Reads the login from cookies and today's date, so it runs per request
// (never cached). io() tells Next.js that, before anything reads the clock.
async function HomeContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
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
  // ?child=<id> shows only that child's memories.
  const wanted = (await searchParams).child;
  const child = children.find((c) => isUuid(wanted) && c.id === wanted) ?? null;
  const first = toTimeline(await listMemories(me, { childId: child?.id }));
  const editable = canWrite(me.role);
  const pill = "rounded-full border px-4 py-2";

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 py-10">
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <Image src="/icon-192.png" alt="" width={48} height={48} className="rounded-2xl" priority />
          <h1 className="flex-1 text-2xl font-semibold tracking-tight">{me.familyName ?? appName}</h1>
        </div>
        <nav className="flex gap-2">
          <Link href="/children" className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-stone-700">Children</Link>
          {editable && (
            <Link href="/reminders" className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-stone-700">Reminders</Link>
          )}
          {me.role === "owner" && (
            <Link href="/family" className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-stone-700">Family</Link>
          )}
        </nav>
      </header>

      {editable && (
        <Link href="/memories/new" className="rounded-xl bg-stone-800 px-6 py-4 text-center text-lg font-medium text-white">
          Post a memory
        </Link>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium text-stone-600">Timeline</h2>
        {children.length > 0 ? (
          <nav aria-label="Show memories of" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
            <Link href="/" replace scroll={false}
              className={`${pill} shrink-0 ${child ? "border-stone-300 bg-white text-stone-700" : "border-stone-800 bg-stone-800 text-white"}`}>
              Everyone
            </Link>
            {children.map((c) => (
              <Link key={c.id} href={`/?child=${c.id}`} replace scroll={false}
                className={`${pill} shrink-0 ${child?.id === c.id ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 bg-white text-stone-700"}`}>
                {c.name}
              </Link>
            ))}
          </nav>
        ) : editable ? (
          <p className="text-stone-500">
            <Link href="/children" className="underline">Add your children</Link> to see their ages on every memory.
          </p>
        ) : null}
        {first.length === 0 ? (
          <p className="text-stone-500">{child ? `No memories with ${child.name} yet.` : "No memories yet."}</p>
        ) : (
          // A different child starts a fresh timeline.
          <Timeline key={child?.id ?? "everyone"} first={first} childId={child?.id ?? null} pageSize={PAGE_SIZE} />
        )}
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
