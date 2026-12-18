"use client";
import { useRef } from "react";
import { clock } from "@/lib/video-poster";
import { mediaLink } from "../actions";

// Plays a video or voice note on the memory's page. Its link works for 10
// minutes; if it has run out (say, after the phone slept), a fresh one is
// fetched and playback carries on from the same moment.
function useFreshLink(id: string) {
  const tries = useRef(0);
  return async (el: HTMLMediaElement) => {
    if (tries.current >= 2) return;
    tries.current++;
    const at = el.currentTime;
    const wasPlaying = !el.paused;
    const link = await mediaLink(id).catch(() => null);
    if (!link) return;
    el.src = link;
    el.addEventListener("loadedmetadata", () => {
      el.currentTime = at;
      if (wasPlaying) el.play().catch(() => {});
    }, { once: true });
    el.load();
  };
}

export function VideoPlayer({ id, url, poster, width, height, durationMs }: {
  id: string; url: string; poster: string; width: number | null; height: number | null; durationMs: number | null;
}) {
  const refresh = useFreshLink(id);
  return (
    <figure className="relative">
      <video controls playsInline preload="none" src={url} poster={poster || undefined}
        width={width ?? undefined} height={height ?? undefined}
        aria-label={`Video${durationMs ? `, ${clock(durationMs)}` : ""}`}
        onError={(e) => refresh(e.currentTarget)}
        className="h-auto max-h-[80vh] w-full rounded-2xl bg-stone-900" />
    </figure>
  );
}

export function VoicePlayer({ id, url, durationMs }: { id: string; url: string; durationMs: number }) {
  const refresh = useFreshLink(id);
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-soft p-2">
      <span className="pl-2 text-xl" aria-hidden>🎙</span>
      <audio controls preload="none" src={url} aria-label={`Voice note, ${clock(durationMs)}`}
        onError={(e) => refresh(e.currentTarget)} className="h-10 min-w-0 flex-1" />
    </div>
  );
}
