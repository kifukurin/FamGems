"use client";
import { useEffect, useRef, useState } from "react";
import { clock } from "@/lib/video-poster";

export const VOICE_LIMIT_MS = 120_000; // recording stops by itself at 2:00

export type Recording = { blob: Blob; type: "audio/mp4" | "audio/webm"; durationMs: number; url: string };

// iPhones record audio/mp4; most other browsers audio/webm. Recorded here,
// in the app, so the file carries no location.
function pickType(): Recording["type"] | null {
  if (typeof MediaRecorder === "undefined") return null;
  if (MediaRecorder.isTypeSupported("audio/mp4")) return "audio/mp4";
  if (MediaRecorder.isTypeSupported("audio/webm")) return "audio/webm";
  return null;
}

/** Record a voice note: tap to start, tap Stop (or it stops at 2:00). */
export function VoiceRecorder({ onDone, disabled }: { onDone: (r: Recording) => void; disabled: boolean }) {
  const [state, setState] = useState<"idle" | "asking" | "recording">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ recorder: MediaRecorder; stream: MediaStream; started: number; timer: number } | null>(null);

  // Let go of the microphone if the page is left mid-recording.
  useEffect(() => () => stopAll(), []);

  function stopAll() {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    if (r.recorder.state !== "inactive") r.recorder.stop();
    r.stream.getTracks().forEach((t) => t.stop());
  }

  async function start() {
    setError(null);
    const type = pickType();
    if (!type) return setError("This browser can't record voice notes.");
    setState("asking");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState("idle");
      return setError("The microphone isn't allowed. You can allow it in your phone's Settings, for Safari.");
    }
    const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 64_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      const durationMs = Math.min(VOICE_LIMIT_MS, Date.now() - (rec.current?.started ?? Date.now()));
      rec.current = null;
      setState("idle");
      setElapsed(0);
      const blob = new Blob(chunks, { type });
      if (blob.size === 0 || durationMs < 500) return setError("That was too short. Tap to try again.");
      onDone({ blob, type, durationMs, url: URL.createObjectURL(blob) });
    };
    const started = Date.now();
    const timer = window.setInterval(() => {
      const ms = Date.now() - started;
      setElapsed(ms);
      if (ms >= VOICE_LIMIT_MS) stopAll();
    }, 250);
    rec.current = { recorder, stream, started, timer };
    recorder.start(1000);
    setState("recording");
  }

  return (
    <div className="flex flex-col gap-1">
      {state === "recording" ? (
        <button type="button" onClick={stopAll}
          className="flex items-center justify-center gap-3 rounded-xl bg-red-600 px-4 py-4 text-lg font-medium text-white">
          <span className="h-3 w-3 animate-pulse rounded-full bg-white" aria-hidden />
          Stop · {clock(elapsed)} <span className="font-normal opacity-80">of 2:00</span>
        </button>
      ) : (
        <button type="button" onClick={start} disabled={disabled || state === "asking"}
          className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 bg-white px-4 py-4 text-lg text-stone-600 disabled:opacity-50">
          <span aria-hidden>🎙</span> Record a voice note
        </button>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
