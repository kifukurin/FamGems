import Image from "next/image";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { appName } from "@/lib/app-name";
import { today } from "@/lib/age";
import { canWrite, FAMILY_TIME_ZONE, getMyFamily, type Child } from "@/lib/family";
import { listDates, listMemories, listOnThisDay, longDate, PAGE_SIZE, toTimeline } from "@/lib/memories";
import { cleanFilter, countByMonth, monthLabel } from "@/lib/timeline";
import { yearsAgo } from "@/lib/on-this-day";
import { isUuid } from "@/lib/memory-input";
import { signOut } from "./actions";
import { NavBar } from "./nav-bar";
import { MonthSlider } from "./month-slider";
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
  // ?child=<id> shows only that child's memories; ?month=2024-03 starts
  // the timeline at that month (from the slider).
  const params = await searchParams;
  const child = children.find((c) => isUuid(params.child) && c.id === params.child) ?? null;
  const filter = cleanFilter({ childId: child?.id, month: params.month });
  const [first, dates] = await Promise.all([listMemories(me, filter).then(toTimeline), listDates(me, filter.childId)]);
  const months = countByMonth(dates);
  const now = today(FAMILY_TIME_ZONE);
  const thisDay = child || filter.month ? [] : toTimeline(await listOnThisDay(me, now));
  const editable = canWrite(me.role);
  const pill = "rounded-full border px-4 py-2";

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-10">
      <header className="flex items-center gap-3">
        <Image src="/icon-192.png" alt="" width={48} height={48} className="rounded-2xl shadow-sm" priority />
        <h1 className="flex-1 text-2xl font-semibold tracking-tight">{me.familyName ?? appName}</h1>
        <Link href="/search" aria-label="Search" className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-stone-600 shadow-sm ring-1 ring-soft">
          <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" />
          </svg>
        </Link>
      </header>

      {thisDay.length > 0 && (
        <section aria-labelledby="on-this-day" className="flex flex-col gap-3 rounded-2xl bg-soft p-4">
          <h2 id="on-this-day" className="text-lg font-semibold text-deep">On this day</h2>
          <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {thisDay.map((m) => (
              <li key={m.id} className={`snap-start ${thisDay.length === 1 ? "w-full" : "w-56 shrink-0"}`}>
                <Link href={`/memories/${m.id}`} className="flex flex-col gap-2 rounded-xl bg-white p-2 shadow-sm">
                  {m.picture && (
                    // eslint-disable-next-line @next/next/no-img-element -- private, short-lived links
                    <img src={m.picture} alt="" className="aspect-[4/3] w-full rounded-lg bg-stone-200 object-cover" />
                  )}
                  <span className="px-1 font-medium">
                    {yearsAgo(now, m.date)}
                    {m.video && <span className="ml-2" aria-label="Video">▶</span>}
                    {m.voice && <span className="ml-2" aria-label="Has a voice note">🎙</span>}
                    {m.visibility === "private" && <span className="ml-2 text-sm font-normal text-stone-500">🔒 Private</span>}
                  </span>
                  <span className="-mt-2 px-1 text-sm text-stone-500">{longDate(m.date)}</span>
                  {m.ages.map((a) => (
                    <span key={a.name} className="-mt-1 px-1 text-sm text-stone-500">{a.name}: {a.age}</span>
                  ))}
                  {m.note && <span className="line-clamp-2 px-1 pb-1 text-stone-600">{m.note}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="sr-only">Timeline</h2>
        {children.length > 0 ? (
          <nav aria-label="Show memories of" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
            <Link href="/" replace scroll={false}
              className={`${pill} shrink-0 ${child ? "border-stone-300 bg-white text-stone-700" : "border-brand bg-brand text-white"}`}>
              Everyone
            </Link>
            {children.map((c) => (
              <Link key={c.id} href={`/?child=${c.id}`} replace scroll={false}
                className={`${pill} shrink-0 ${child?.id === c.id ? "border-brand bg-brand text-white" : "border-stone-300 bg-white text-stone-700"}`}>
                {c.name}
              </Link>
            ))}
          </nav>
        ) : editable ? (
          <p className="text-stone-500">
            <Link href="/children" className="underline">Add your children</Link> to see their ages on every memory.
          </p>
        ) : null}
        {filter.month && (
          <p className="flex items-center justify-between gap-3 rounded-2xl bg-soft px-4 py-2 text-deep">
            <span>From {monthLabel(`${filter.month}-01`)} back</span>
            <Link href={child ? `/?child=${child.id}` : "/"} className="shrink-0 font-medium underline">Back to newest</Link>
          </p>
        )}
        {first.length === 0 ? (
          <p className="text-stone-500">{child ? `No memories with ${child.name} yet.` : "No memories yet."}</p>
        ) : (
          // A different child or month starts a fresh timeline.
          <Timeline key={`${child?.id ?? "everyone"} ${filter.month ?? ""}`} first={first} filter={filter} pageSize={PAGE_SIZE} />
        )}
        <MonthSlider key={child?.id ?? "everyone"} months={months} filter={filter} />
      </section>

      <NavBar canPost={editable} />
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
      <Link href="/login" className="rounded-xl bg-brand px-6 py-3 text-lg font-medium text-white">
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
