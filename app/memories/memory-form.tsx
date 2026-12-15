"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { readPhotoInfo, stripMetadata, takenAtIso } from "@/lib/exif";
import { MAX_PHOTOS } from "@/lib/memory-input";
import { PREVIEW_EDGE, PREVIEW_QUALITY, resizePhoto } from "@/lib/resize-photo";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { discardPhotos, saveMemory } from "./actions";

const input =
  "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-stone-500";
const button = "rounded-xl bg-stone-800 px-5 py-3 text-lg font-medium text-white disabled:opacity-50";

type Kid = { id: string; name: string };
type Existing = { id: string; url: string };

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
  blob: Blob;
  small: Blob | null; // the timeline preview (null if it couldn't be made)
  preview: string;
  width: number;
  height: number;
  takenDate?: string;
  takenAt: string | null;
  gps?: Place;
};

export type MemoryFormProps = {
  kids: Kid[];
  today: string;
  memory?: {
    id: string;
    date: string;
    note: string;
    visibility: "private" | "family";
    childIds: string[];
    photos: Existing[];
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

function Form({ kids, today, memory }: MemoryFormProps) {
  const router = useRouter();
  const [date, setDate] = useState(memory?.date ?? today);
  const dateTouched = useRef(Boolean(memory));
  const [note, setNote] = useState(memory?.note ?? "");
  const [visibility, setVisibility] = useState<"private" | "family">(memory?.visibility ?? "private");
  const [childIds, setChildIds] = useState<string[]>(memory?.childIds ?? []);
  const [kept, setKept] = useState<Existing[]>(memory?.photos ?? []);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [location, setLocation] = useState<Place | null>(memory?.location ?? null);
  const locationChanged = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const removed = (memory?.photos ?? []).filter((p) => !kept.includes(p)).map((p) => p.id);
  const room = MAX_PHOTOS - kept.length - picked.length;

  // Each photo is read and redrawn here, on the phone. The redraw drops all
  // hidden details (GPS location included), so the uploaded FILE never carries
  // them. The place is read first and saved separately (owners/editors only).
  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const list = [...files].slice(0, Math.max(0, room));
    if (files.length > list.length) setError(`Up to ${MAX_PHOTOS} photos per memory.`);
    setBusy("Preparing photos…");
    const added: Picked[] = [];
    let failed = 0;
    for (const file of list) {
      try {
        const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
        const info = readPhotoInfo(head);
        const { blob, width, height } = await cleanJpeg(file);
        // The small timeline preview is made from the cleaned photo, and
        // cleaned again. Without one, the timeline shows the photo itself.
        const small = await cleanJpeg(blob, { maxEdge: PREVIEW_EDGE, quality: PREVIEW_QUALITY })
          .then((r) => r.blob).catch(() => null);
        added.push({
          key: crypto.randomUUID(), blob, small, width, height,
          preview: URL.createObjectURL(small ?? blob),
          takenDate: info.taken?.date,
          takenAt: takenAtIso(info.taken),
          gps: info.gps,
        });
      } catch {
        failed++;
      }
    }
    if (failed) setError(failed === 1 ? "One photo couldn't be read." : `${failed} photos couldn't be read.`);
    setPicked((p) => [...p, ...added]);
    // Fill in the date from the earliest photo, unless the date was chosen by hand.
    const dates = added.map((a) => a.takenDate).filter(Boolean).sort() as string[];
    if (!dateTouched.current && dates.length && dates[0] <= today) setDate(dates[0]);
    // Take the place from the first photo that has one, if there's none yet.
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
      if (gone) URL.revokeObjectURL(gone.preview);
      return p.filter((x) => x.key !== key);
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy("Saving…");
    const result = await saveMemory({
      ...(memory ? { id: memory.id } : {}),
      date, note, visibility, childIds,
      removePhotoIds: removed,
      newPhotos: picked.map((p) => ({
        width: p.width, height: p.height, bytes: p.blob.size, takenAt: p.takenAt, previewBytes: p.small?.size ?? null,
      })),
      ...(locationChanged.current ? { location } : {}),
    }).catch(() => ({ error: "Couldn't save. Please check your connection and try again." }));
    if ("error" in result) {
      setError(result.error);
      setBusy(null);
      return;
    }

    const storage = supabaseBrowser().storage.from("photos");
    const failedIds: string[] = [];
    for (const [i, up] of result.uploads.entries()) {
      setBusy(`Uploading photo ${i + 1} of ${result.uploads.length}…`);
      const { error: upError } = await storage.upload(up.path, picked[i].blob, {
        contentType: "image/jpeg",
        upsert: false,
      });
      if (upError) failedIds.push(up.photoId);
      // If the preview fails, the timeline just shows the photo itself.
      else if (up.previewPath && picked[i].small) {
        await storage.upload(up.previewPath, picked[i].small!, { contentType: "image/jpeg", upsert: false }).catch(() => {});
      }
    }
    if (failedIds.length) await discardPhotos(result.id, failedIds).catch(() => {});
    picked.forEach((p) => URL.revokeObjectURL(p.preview));
    router.push(`/memories/${result.id}${failedIds.length ? `?failed=${failedIds.length}` : ""}`);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <section className="flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-2">
          {kept.map((p) => (
            <Thumb key={p.id} src={p.url} onRemove={() => setKept((k) => k.filter((x) => x !== p))} />
          ))}
          {picked.map((p) => (
            <Thumb key={p.key} src={p.preview} onRemove={() => unpick(p.key)} />
          ))}
        </div>
        {room > 0 && (
          <label className="flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-stone-300 bg-white px-4 py-6 text-lg text-stone-600">
            {kept.length + picked.length ? "Add more photos" : "Choose photos"}
            <input
              type="file" accept="image/*" multiple className="sr-only" disabled={Boolean(busy)}
              onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
            />
          </label>
        )}
        <p className="text-sm text-stone-500">Hidden details (including location) are removed from the photo files on this phone before upload.</p>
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
                <label key={k.id} className={`cursor-pointer rounded-full border px-4 py-2 text-lg ${on ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 bg-white text-stone-700"}`}>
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

function Thumb({ src, onRemove }: { src: string; onRemove: () => void }) {
  return (
    <div className="relative aspect-square overflow-hidden rounded-xl bg-stone-200">
      {/* eslint-disable-next-line @next/next/no-img-element -- private, short-lived links */}
      <img src={src} alt="" className="h-full w-full object-cover" />
      <button type="button" onClick={onRemove} aria-label="Remove photo"
        className="absolute top-1 right-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-lg text-white">
        ×
      </button>
    </div>
  );
}

function Choice(props: { name: string; checked: boolean; onChange: () => void; title: string; detail: string }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 ${props.checked ? "border-stone-800 bg-white" : "border-stone-300 bg-white/60"}`}>
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onChange} className="h-5 w-5 accent-stone-800" />
      <span className="flex flex-col">
        <span className="text-lg">{props.title}</span>
        <span className="text-sm text-stone-500">{props.detail}</span>
      </span>
    </label>
  );
}
