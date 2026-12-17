"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { TimelineFilter } from "@/lib/timeline";

type Month = { month: string; label: string; count: number };

// A slider down the right-hand edge, for jumping through a long timeline:
// drag it (or tap a spot) and let go on a month. A month already on the
// page is scrolled to; otherwise the timeline reloads starting there.
// It only moves around: the page still loads memories the usual way.
export function MonthSlider({ months, filter }: { months: Month[]; filter: TimelineFilter }) {
  const router = useRouter();
  const rail = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(() => Math.max(0, months.findIndex((m) => m.month === filter.month)));
  const [held, setHeld] = useState<number | null>(null);
  const last = months.length - 1;

  // Follow the month at the top of the screen while scrolling.
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let top: string | null = null;
        for (const el of document.querySelectorAll<HTMLElement>("section[data-month]")) {
          if (el.offsetParent === null) continue; // a hidden, earlier page
          if (el.getBoundingClientRect().top > 120) break;
          top = el.dataset.month ?? null;
        }
        const i = months.findIndex((m) => m.month === top);
        if (i >= 0) setCurrent(i);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [months]);

  if (months.length < 3) return null;

  function at(y: number) {
    const r = rail.current!.getBoundingClientRect();
    return Math.min(last, Math.max(0, Math.round(((y - r.top) / r.height) * last)));
  }

  function go(i: number) {
    setCurrent(i);
    const shown = [...document.querySelectorAll<HTMLElement>(`section[data-month="${months[i].month}"]`)]
      .find((el) => el.offsetParent !== null);
    if (shown) return shown.scrollIntoView({ block: "start" });
    const q = new URLSearchParams();
    if (filter.childId) q.set("child", filter.childId);
    if (i > 0) q.set("month", months[i].month);
    router.push(q.size ? `/?${q}` : "/");
  }

  const shown = held ?? current;
  const pos = (i: number) => `${(i / last) * 100}%`;
  const years = months.flatMap((m, i) => (i === 0 || months[i - 1].month.slice(0, 4) !== m.month.slice(0, 4) ? [{ i, year: m.month.slice(0, 4) }] : []));

  return (
    <div
      ref={rail}
      role="slider"
      tabIndex={0}
      aria-label="Jump to a month"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={shown}
      aria-valuetext={months[shown].label}
      className="fixed right-0 top-[calc(env(safe-area-inset-top)+6rem)] bottom-[calc(env(safe-area-inset-bottom)+7.5rem)] z-30 w-9 touch-none select-none outline-none"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(at(e.clientY)); }}
      onPointerMove={(e) => { if (held !== null) setHeld(at(e.clientY)); }}
      onPointerUp={() => { if (held !== null) go(held); setHeld(null); }}
      onPointerCancel={() => setHeld(null)}
      onKeyDown={(e) => {
        const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        if (!step) return;
        e.preventDefault();
        go(Math.min(last, Math.max(0, current + step)));
      }}
    >
      {/* The rail and its handle (faint until touched). */}
      <span className={`absolute inset-y-0 right-2 w-1 rounded-full transition-colors ${held === null ? "bg-stone-300/40" : "bg-stone-300/80"}`} />
      <span className={`absolute right-1 -mt-5 h-10 w-3 rounded-full shadow transition-colors ${held === null ? "bg-brand/50" : "bg-brand"}`}
        style={{ top: pos(shown) }} />
      {held !== null && (
        <>
          {years.map((y) => (
            <span key={y.year} className="absolute right-6 -mt-2.5 rounded-full bg-white/90 px-1.5 text-xs font-medium text-stone-500 shadow-sm"
              style={{ top: pos(y.i) }}>{y.year}</span>
          ))}
          <span className="absolute right-16 -mt-5 flex h-10 items-center whitespace-nowrap rounded-full bg-brand px-4 font-semibold text-white shadow-lg"
            style={{ top: pos(held) }}>
            {months[held].label}
            <span className="ml-2 text-sm font-normal opacity-80">{months[held].count}</span>
          </span>
        </>
      )}
    </div>
  );
}
