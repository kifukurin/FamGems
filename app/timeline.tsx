"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { appendPage, dayLabel, groupByMonth, type TimelineFilter, type TimelineItem } from "@/lib/timeline";
import { olderMemories } from "./timeline-actions";

// The first page comes from the server with the page; older ones load as
// you scroll near the bottom (or tap "Show older memories").
export function Timeline({ first, filter, pageSize }: { first: TimelineItem[]; filter: TimelineFilter; pageSize: number }) {
  const [older, setOlder] = useState<TimelineItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [failed, setFailed] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  // Always start from the server's latest first page (e.g. after posting),
  // with any older pages already loaded after it.
  const items = appendPage(first, older);
  const done = reachedEnd || first.length < pageSize;

  async function loadMore() {
    if (loading || done) return;
    setLoading(true);
    setFailed(false);
    try {
      const page = await olderMemories(first.length + older.length, filter);
      setOlder((o) => appendPage(o, page));
      if (page.length < pageSize) setReachedEnd(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const el = bottom.current;
    if (!el || done || failed) return;
    const watcher = new IntersectionObserver((seen) => { if (seen[0].isIntersecting) loadMore(); }, { rootMargin: "600px" });
    watcher.observe(el);
    return () => watcher.disconnect();
  });

  return (
    <div className="flex flex-col gap-6">
      {groupByMonth(items).map((g) => (
        <section key={g.month} data-month={g.month} className="flex scroll-mt-2 flex-col gap-3">
          <h3 className="sticky top-2 z-10 w-fit rounded-full bg-white/95 px-4 py-1.5 font-semibold text-deep shadow-sm ring-1 ring-soft backdrop-blur">
            {g.label}
          </h3>
          <ul className="flex flex-col gap-3">
            {g.items.map((m) => <Card key={m.id} m={m} />)}
          </ul>
        </section>
      ))}
      <div ref={bottom} className="flex justify-center">
        {!done && (
          <button type="button" onClick={loadMore} disabled={loading} className="text-stone-500 underline disabled:no-underline">
            {loading ? "Loading…" : failed ? "Couldn't load. Tap to try again" : "Show older memories"}
          </button>
        )}
        {done && items.length > pageSize && <p className="text-sm text-stone-400">That&apos;s everything.</p>}
      </div>
    </div>
  );
}

function Card({ m }: { m: TimelineItem }) {
  return (
    <li>
      <Link href={`/memories/${m.id}`} className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm">
        <span className="relative h-24 w-24 shrink-0">
          {m.picture ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, short-lived links
            <img src={m.picture} alt="" loading="lazy" className="h-24 w-24 rounded-xl bg-stone-200 object-cover" />
          ) : (
            <span className="flex h-24 w-24 items-center justify-center rounded-xl bg-stone-100 text-3xl text-stone-300">
              {m.video ? "▶" : m.voice ? "🎙" : "✎"}
            </span>
          )}
          {m.video && m.picture && (
            <span className="absolute bottom-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-xs text-white" aria-label="Video">▶</span>
          )}
        </span>
        <span className="flex min-w-0 flex-col justify-center gap-1">
          <span className="font-medium">
            {dayLabel(m.date)}
            {m.voice && <span className="ml-2" aria-label="Has a voice note">🎙</span>}
            {m.visibility === "private" && <span className="ml-2 text-sm font-normal text-stone-500">🔒 Private</span>}
          </span>
          {m.ages.map((a) => (
            <span key={a.name} className="text-sm text-stone-500">{a.name}: {a.age}</span>
          ))}
          {m.note && <span className="line-clamp-2 text-stone-600">{m.note}</span>}
          {m.reactions.length > 0 && (
            <span className="text-sm text-stone-500" aria-label="Reactions">
              {m.reactions.map((r) => `${r.emoji} ${r.count}`).join("  ")}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
