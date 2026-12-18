"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { readPhotoInfo, stripMetadata, takenAtIso } from "@/lib/exif";
import { countError, MAX_PHOTOS, MAX_VIDEO_BYTES, MAX_VIDEO_MS, MAX_VIDEOS } from "@/lib/memory-input";
import { PREVIEW_EDGE, PREVIEW_QUALITY, resizePhoto } from "@/lib/resize-photo";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { cleanVideoFile } from "@/lib/video";
import { clock, videoPoster } from "@/lib/video-poster";
import { discardPhotos, saveMemory, type Upload } from "./actions";
import { VoiceRecorder, type Recording } from "./voice-recorder";

const input =
  "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-stone-500";
const button = "rounded-xl bg-brand px-5 py-3 text-lg font-medium text-white disabled:opacity-50";

type Kid = { id: string; name: string };
type Existing = { id: string; url: string; kind: "photo" | "video"; durationMs: number | null };
type ExistingVoice = { id: string; url: string; durationMs: number };

// Redraws a photo on a fresh canvas, then strips any hidden section the
// browser added itself (iPhone Safari does), and checks nothing is left.
async function cleanJpeg(source: Blob, options?: { maxEdge: number; quality: number }) {
  const resized = await resizePhoto(source, options);
  const clean = stripMetadata(new Uint8Array(await resized.blob.arrayBuffer()));
  const check = clean && readPhotoInfo(clean);
  if (!clean || !check || check.hasGps || check.hasExif) throw new Error("hidden data left");
  return { blob: new Blob([clean as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), width: resized.width, height: resized.height };
}
type Place = { lat: number; lng: number };
type Picked = {
  key: string;
  kind: "photo" | "video";
  type: string; // image/jpeg, video/mp4 or video/quicktime
  durationMs: number | null;
  blob: Blob;
  small: Blob | null; // the timeline preview (null if it couldn't be made)
  preview: string; // what this screen shows ("" for a video without a preview)
  width: number;
  height: number;
  takenDate?: string;
  takenAt: string | null;
  gps?: Place;
};

export type MemoryFormProps = {
  kids: Kid[];
  today: string;
  videos: boolean; // whether video storage is set up
  memory?: {
    id: string;
    date: string;
    note: string;
    visibility: "private" | "family";
    childIds: string[];
    photos: Existing[];
    voice: ExistingVoice | null;
    location: Place | null;
  };
};

// Next.js keeps recently visited pages alive in the background, with what was
// typed in them. Opening this form by a link or after posting starts fresh
// (so an already-posted photo can't be posted twice); the Back button still
// restores a half-written memory.
export function MemoryForm(props: MemoryFormProps) {
  const { bfcacheId } = useRouter();
  return <Form key={bfcacheId} {...props} />;
}

function Form({ kids, today, videos, memory }: MemoryFormProps) {
  const router = useRouter();
  const [date, setDate] = useState(memory?.date ?? today);
  const dateTouched = useRef(Boolean(memory));
  const [note, setNote] = useState(memory?.note ?? "");
  const [visibility, setVisibility] = useState<"private" | "family">(memory?.visibility ?? "private");
  const [childIds, setChildIds] = useState<string[]>(memory?.childIds ?? []);
  const [kept, setKept] = useState<Existing[]>(memory?.photos ?? []);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [voiceKept, setVoiceKept] = useState<ExistingVoice | null>(memory?.voice ?? null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [location, setLocation] = useState<Place | null>(memory?.location ?? null);
  const locationChanged = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const removed = [
    ...(memory?.photos ?? []).filter((p) => !kept.includes(p)).map((p) => p.id),
    ...(memory?.voice && !voiceKept ? [memory.voice.id] : []),
  ];
  const room = MAX_PHOTOS - kept.length - picked.length;
  const videoRoom = MAX_VIDEOS - [...kept, ...picked].filter((p) => p.kind === "video").length;
  const hasVoice = Boolean(voiceKept || recording);

  // Each photo is read and redrawn here, on the phone. The redraw drops all
  // hidden details (GPS location included), so the uploaded FILE never carries
  // them. The place is read first and saved separately (owners/editors only).
  // Videos are cleaned too (lib/video.ts) and get a preview picture.
  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const all = [...files];
    const list = all.slice(0, Math.max(0, room));
    const problems: string[] = [];
    if (all.length > list.length) problems.push(`Up to ${MAX_PHOTOS} photos and videos per memory.`);
    const added: Picked[] = [];
    let failed = 0;
    let videosLeft = videoRoom;
    for (const [i, file] of list.entries()) {
      const isVideo = file.type.startsWith("video/") || /\.(mov|mp4|m4v)$/i.test(file.name);
      setBusy(list.length > 1 ? `Preparing ${i + 1} of ${list.length}…` : isVideo ? "Preparing video…" : "Preparing photo…");
      try {
        if (isVideo) {
          if (!videos) { problems.push("Videos aren't switched on yet."); continue; }
          if (videosLeft <= 0) { problems.push(`Up to ${MAX_VIDEOS} videos per memory.`); continue; }
          if (file.size > MAX_VIDEO_BYTES) { problems.push("That video is too big to upload."); continue; }
          const { blob, info } = await cleanVideoFile(file);
          const poster = await videoPoster(blob).catch(() => null);
          const durationMs = info.durationMs || poster?.durationMs || 0;
          if (!durationMs) { failed++; continue; }
          if (durationMs > MAX_VIDEO_MS) {
            problems.push(`This video is ${clock(durationMs)}. Videos can be up to 1 minute. Trim it in Photos first (Edit, then drag the ends).`);
            continue;
          }
          const small = poster
            ? await cleanJpeg(poster.blob, { maxEdge: PREVIEW_EDGE, quality: PREVIEW_QUALITY }).then((r) => r.blob).catch(() => null)
            : null;
          videosLeft--;
          added.push({
            key: crypto.randomUUID(), kind: "video", durationMs, blob, small,
            type: file.type === "video/quicktime" || /\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4",
            width: poster?.width ?? 0, height: poster?.height ?? 0,
            preview: small ? URL.createObjectURL(small) : "",
            takenDate: info.taken?.date, takenAt: info.taken?.iso ?? null, gps: info.gps,
          });
          continue;
        }
        const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
        const info = readPhotoInfo(head);
        const { blob, width, height } = await cleanJpeg(file);
        // The small timeline preview is made from the cleaned photo, and
        // cleaned again. Without one, the timeline shows the photo itself.
        const small = await cleanJpeg(blob, { maxEdge: PREVIEW_EDGE, quality: PREVIEW_QUALITY })
          .then((r) => r.blob).catch(() => null);
        added.push({
          key: crypto.randomUUID(), kind: "photo", type: "image/jpeg", durationMs: null, blob, small, width, height,
          preview: URL.createObjectURL(small ?? blob),
          takenDate: info.taken?.date,
          takenAt: takenAtIso(info.taken),
          gps: info.gps,
        });
      } catch {
        failed++;
      }
    }
    if (failed) problems.push(failed === 1 ? "One file couldn't be read." : `${failed} files couldn't be read.`);
    if (problems.length) setError([...new Set(problems)].join(" "));
    setPicked((p) => [...p, ...added]);
    // Fill in the date from the earliest photo or video, unless the date was chosen by hand.
    const dates = added.map((a) => a.takenDate).filter(Boolean).sort() as string[];
    if (!dateTouched.current && dates.length && dates[0] <= today) setDate(dates[0]);
    // Take the place from the first one that has one, if there's none yet.
    const firstPlace = added.find((a) => a.gps)?.gps;
    if (firstPlace && !location) {
      setLocation(firstPlace);
      locationChanged.current = true;
    }
    setBusy(null);
  }

  function unpick(key: string) {
    setPicked((p) => {
      const gone = p.find((x) => x.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return p.filter((x) => x.key !== key);
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const tooMany = countError([...[...kept, ...picked].map((p): string => p.kind), ...(hasVoice ? ["voice"] : [])]);
    if (tooMany) return setError(tooMany);
    setBusy("Saving…");
    // Everything new, in order: photos and videos as picked, then the voice note.
    const items = [
      ...picked.map((p) => ({
        kind: p.kind, type: p.type, width: p.width || null, height: p.height || null, bytes: p.blob.size,
        takenAt: p.takenAt, previewBytes: p.small?.size ?? null, durationMs: p.durationMs,
      })),
      ...(recording ? [{ kind: "voice", type: recording.type, bytes: recording.blob.size, durationMs: recording.durationMs }] : []),
    ];
    const files: { blob: Blob; small: Blob | null; type: string }[] = [
      ...picked.map((p) => ({ blob: p.blob, small: p.small, type: p.type })),
      ...(recording ? [{ blob: recording.blob, small: null, type: recording.type }] : []),
    ];
    const result = await saveMemory({
      ...(memory ? { id: memory.id } : {}),
      date, note, visibility, childIds,
      removePhotoIds: removed,
      newPhotos: items,
      ...(locationChanged.current ? { location } : {}),
    }).catch(() => ({ error: "Couldn't save. Please check your connection and try again." }));
    if ("error" in result) {
      setError(result.error);
      setBusy(null);
      return;
    }

    const storage = supabaseBrowser().storage.from("photos");
    const failedIds: string[] = [];
    const total = result.uploads.length;
    for (const [i, up] of result.uploads.entries()) {
      const f = files[i];
      const what = up.kind === "video" ? "video" : up.kind === "voice" ? "voice note" : "photo";
      const label = total > 1 ? `Uploading ${i + 1} of ${total}` : `Uploading ${what}`;
      setBusy(`${label}…`);
      const ok = up.kind === "video"
        ? await putVideo(up, f.blob, f.type, (pct) => setBusy(`${label}… ${pct}%`))
        : !(await storage.upload(up.path, f.blob, { contentType: f.type, upsert: false })).error;
      if (!ok) failedIds.push(up.photoId);
      // If the preview fails, the timeline shows the photo itself (or a ▶ tile).
      else if (up.previewPath && f.small) {
        await storage.upload(up.previewPath, f.small, { contentType: "image/jpeg", upsert: false }).catch(() => {});
      }
    }
    if (failedIds.length) await discardPhotos(result.id, failedIds).catch(() => {});
    picked.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
    if (recording) URL.revokeObjectURL(recording.url);
    router.push(`/memories/${result.id}${failedIds.length ? `?failed=${failedIds.length}` : ""}`);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <section className="flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-2">
          {kept.map((p) => (
            <Thumb key={p.id} src={p.url} durationMs={p.durationMs} onRemove={() => setKept((k) => k.filter((x) => x !== p))} />
          ))}
          {picked.map((p) => (
            <Thumb key={p.key} src={p.preview} durationMs={p.durationMs} onRemove={() => unpick(p.key)} />
          ))}
        </div>
        {room > 0 && (
          <label className="flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-stone-300 bg-white px-4 py-6 text-lg text-stone-600">
            {videos
              ? kept.length + picked.length ? "Add more photos or videos" : "Add photos or videos"
              : kept.length + picked.length ? "Add more photos" : "Choose photos"}
            <input
              type="file" accept={videos ? "image/*,video/*" : "image/*"} multiple className="sr-only" disabled={Boolean(busy)}
              onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
            />
          </label>
        )}
        <p className="text-sm text-stone-500">
          Hidden details (including location) are removed from the {videos ? "photo and video" : "photo"} files on this phone before upload.
          {videos && " Videos can be up to 1 minute, 3 per memory."}
        </p>
      </section>

      <section className="flex flex-col gap-2">
        {voiceKept || recording ? (
          <div className="flex items-center gap-2 rounded-xl bg-white p-2">
            <span className="pl-2 text-xl" aria-hidden>🎙</span>
            <audio controls preload="metadata" src={(voiceKept ?? recording)!.url} className="h-10 min-w-0 flex-1" />
            <button type="button" aria-label="Remove voice note" disabled={Boolean(busy)}
              onClick={() => {
                if (recording) URL.revokeObjectURL(recording.url);
                setRecording(null);
                setVoiceKept(null);
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-stone-200 text-lg text-stone-700">×</button>
          </div>
        ) : (
          <VoiceRecorder disabled={Boolean(busy)} onDone={setRecording} />
        )}
      </section>

      {location && (
        <section className="flex items-start justify-between gap-3 rounded-xl bg-white px-4 py-3">
          <p className="text-stone-700">
            📍 Location saved
            <span className="block text-sm text-stone-500">Only the owner and editors can see it, never viewers.</span>
          </p>
          <button type="button" className="shrink-0 text-stone-500 underline"
            onClick={() => { setLocation(null); locationChanged.current = true; }}>
            Remove location
          </button>
        </section>
      )}

      <label className="flex flex-col gap-1 text-stone-600">
        Date
        <input type="date" required value={date} max={today} className={input}
          onChange={(e) => { dateTouched.current = true; setDate(e.target.value); }} />
      </label>

      <label className="flex flex-col gap-1 text-stone-600">
        Note
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={10000}
          placeholder="What happened today?" className={input} />
      </label>

      {kids.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-stone-600">Who&apos;s in it?</legend>
          <div className="flex flex-wrap gap-2">
            {kids.map((k) => {
              const on = childIds.includes(k.id);
              return (
                <label key={k.id} className={`cursor-pointer rounded-full border px-4 py-2 text-lg ${on ? "border-brand bg-brand text-white" : "border-stone-300 bg-white text-stone-700"}`}>
                  <input type="checkbox" className="sr-only" checked={on}
                    onChange={() => setChildIds((c) => (on ? c.filter((x) => x !== k.id) : [...c, k.id]))} />
                  {k.name}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-stone-600">Who can see it?</legend>
        <Choice name="visibility" checked={visibility === "private"} onChange={() => setVisibility("private")}
          title="Private" detail="Only the owner and editors" />
        <Choice name="visibility" checked={visibility === "family"} onChange={() => setVisibility("family")}
          title="Family" detail="Everyone in the family, including viewers" />
      </fieldset>

      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={Boolean(busy)} className={`${button} flex-1`}>
          {busy ?? (memory ? "Save changes" : "Post")}
        </button>
        <button type="button" onClick={() => router.back()} disabled={Boolean(busy)} className="px-3 text-stone-500 underline">
          Cancel
        </button>
      </div>
    </form>
  );
}

function Thumb({ src, durationMs, onRemove }: { src: string; durationMs: number | null; onRemove: () => void }) {
  return (
    <div className="relative aspect-square overflow-hidden rounded-xl bg-stone-200">
      {src && (
        // eslint-disable-next-line @next/next/no-img-element -- private, short-lived links
        <img src={src} alt="" className="h-full w-full object-cover" />
      )}
      {durationMs !== null && (
        <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
          ▶ {clock(durationMs)}
        </span>
      )}
      <button type="button" onClick={onRemove} aria-label={durationMs !== null ? "Remove video" : "Remove photo"}
        className="absolute top-1 right-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-lg text-white">
        ×
      </button>
    </div>
  );
}

// Uploads a video straight to the private video bucket, with progress.
// The link only accepts this exact file (its size and type are signed).
function putVideo(up: Upload, blob: Blob, type: string, progress: (pct: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    if (!up.videoUrl) return resolve(false);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", up.videoUrl);
    xhr.setRequestHeader("content-type", type);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(blob);
  });
}

function Choice(props: { name: string; checked: boolean; onChange: () => void; title: string; detail: string }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 ${props.checked ? "border-brand bg-white" : "border-stone-300 bg-white/60"}`}>
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onChange} className="h-5 w-5 accent-brand" />
      <span className="flex flex-col">
        <span className="text-lg">{props.title}</span>
        <span className="text-sm text-stone-500">{props.detail}</span>
      </span>
    </label>
  );
}
