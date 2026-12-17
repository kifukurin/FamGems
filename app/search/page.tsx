import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { canWrite, getMyFamily } from "@/lib/family";
import { listMemories, PAGE_SIZE, toTimeline } from "@/lib/memories";
import { cleanFilter } from "@/lib/timeline";
import { NavBar } from "../nav-bar";
import { Timeline } from "../timeline";

export const metadata = { title: "Search" };

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-10">
      <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        <Results searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Reads the login, so it runs per request (never cached). The database's
// rules decide which memories each person may see, so search can only
// find memories the person could already see on the timeline.
async function Results({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId) redirect("/");
  const raw = (await searchParams).q;
  const typed = typeof raw === "string" ? raw.slice(0, 100) : "";
  const filter = cleanFilter({ q: typed });
  const found = filter.q ? toTimeline(await listMemories(me, filter)) : [];

  return (
    <>
      {/* key: React keeps a form's typing after a search; start from what was searched. */}
      <form key={`form ${typed}`} role="search" className="flex gap-2">
        <input name="q" type="search" defaultValue={typed} autoFocus={!typed} maxLength={100} enterKeyHint="search"
          placeholder="Words in a note, like beach" aria-label="Search the notes"
          className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-4 py-3 text-base" />
        <button className="rounded-xl bg-brand px-5 py-3 font-medium text-white">Search</button>
      </form>
      {!typed ? (
        <p className="text-stone-500">Finds memories whose note has all the words you type.</p>
      ) : !filter.q ? (
        <p className="text-stone-500">Type a word of at least two letters.</p>
      ) : found.length === 0 ? (
        <p className="text-stone-500">No memories with “{filter.q}”.</p>
      ) : (
        <Timeline key={filter.q} first={found} filter={filter} pageSize={PAGE_SIZE} />
      )}
      <NavBar canPost={canWrite(me.role)} />
    </>
  );
}
