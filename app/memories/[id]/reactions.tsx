"use client";
import { useOptimistic, useState, useTransition } from "react";
import { REACTION_NAMES, toggled, type Reaction, type ReactionCount } from "@/lib/reactions";
import { setReaction } from "../reaction-actions";

// A row of the five reactions. Tap one to add yours; tap again to take it back.
// The change shows straight away and is then saved.
export function Reactions({ memoryId, counts }: { memoryId: string; counts: ReactionCount[] }) {
  const [shown, tap] = useOptimistic(counts, toggled);
  const [, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  function onTap(emoji: Reaction, mine: boolean) {
    setFailed(false);
    startTransition(async () => {
      tap(emoji);
      const { ok } = await setReaction(memoryId, emoji, !mine);
      if (!ok) setFailed(true);
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <div role="group" aria-label="Reactions" className="flex flex-wrap gap-2">
        {shown.map((r) => (
          <button key={r.emoji} type="button" onClick={() => onTap(r.emoji, r.mine)} aria-pressed={r.mine}
            aria-label={`${REACTION_NAMES[r.emoji]}${r.count ? `, ${r.count}` : ""}`}
            className={`flex h-11 min-w-14 items-center justify-center gap-1 rounded-full border px-3 text-xl ${
              r.mine ? "border-stone-800 bg-stone-100" : "border-stone-300 bg-white"}`}>
            <span>{r.emoji}</span>
            {r.count > 0 && <span className="text-base text-stone-600">{r.count}</span>}
          </button>
        ))}
      </div>
      {shown.some((r) => r.people.length > 0) && (
        <p className="text-stone-600">
          {shown.filter((r) => r.people.length > 0).map((r) => `${r.emoji} ${r.people.join(", ")}`).join("  ·  ")}
        </p>
      )}
      {failed && <p role="alert" className="text-sm text-amber-800">Couldn&apos;t save that. Please try again.</p>}
    </div>
  );
}
