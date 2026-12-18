import Link from "next/link";
import { io } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { NavBar } from "../../nav-bar";
import { ageLabel } from "@/lib/age";
import { canWrite, getMyFamily } from "@/lib/family";
import { isUuid } from "@/lib/memory-input";
import { getMemory, longDate } from "@/lib/memories";
import { DeleteMemory } from "./delete-memory";
import { VideoPlayer, VoicePlayer } from "./media";
import { Reactions } from "./reactions";

export default function MemoryPage({ params, searchParams }: PageProps<"/memories/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-5 pt-8">
      <Link href="/" className="text-stone-500 underline">← Back</Link>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        {Promise.all([params, searchParams]).then(([{ id }, sp]) => (
          <MemoryView id={id} failed={Number(sp.failed) || 0} />
        ))}
      </Suspense>
    </main>
  );
}

async function MemoryView({ id, failed }: { id: string; failed: number }) {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId) redirect("/");
  const memory = isUuid(id) ? await getMemory(me, id) : null;
  if (!memory) notFound();

  return (
    <>
      <article className="flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-sm">
        {failed > 0 && (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-amber-800">
            {failed === 1 ? "One file" : `${failed} files`} didn&apos;t upload. Tap Edit to try adding {failed === 1 ? "it" : "them"} again.
          </p>
        )}
        <header className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{longDate(memory.date)}</h1>
          {memory.children.length > 0 && (
            <p className="text-stone-600">
              {memory.children.map((c) => `${c.name}, ${ageLabel(c.birthdate, memory.date).toLowerCase()}`).join(" · ")}
            </p>
          )}
          {memory.visibility === "private" && (
            <p className="text-sm text-stone-500">🔒 Private: only the owner and editors can see this</p>
          )}
        </header>
        {memory.photos.map((p) => p.kind === "video" ? (
          <VideoPlayer key={p.id} id={p.id} url={p.url} poster={p.small} width={p.width} height={p.height} durationMs={p.durationMs} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- private, short-lived links
          <img key={p.id} src={p.url} alt="" width={p.width ?? undefined} height={p.height ?? undefined}
            className="h-auto w-full rounded-2xl bg-stone-200" />
        ))}
        {memory.note && <p className="text-lg leading-7 whitespace-pre-wrap">{memory.note}</p>}
        {memory.voice && <VoicePlayer id={memory.voice.id} url={memory.voice.url} durationMs={memory.voice.durationMs} />}
        <Reactions memoryId={memory.id} counts={memory.reactions} />
        {memory.location && (
          <p className="text-stone-600">
            📍{" "}
            <a className="underline" target="_blank" rel="noopener noreferrer"
              href={`https://maps.apple.com/?q=${memory.location.lat},${memory.location.lng}`}>
              Open in Maps
            </a>
            <span className="block text-sm text-stone-500">Only the owner and editors can see where this was.</span>
          </p>
        )}
        {memory.canEdit && (
          <div className="mt-4 flex items-center gap-4">
            <Link href={`/memories/${memory.id}/edit`} className="rounded-xl bg-brand px-5 py-3 text-lg font-medium text-white">
              Edit
            </Link>
            <DeleteMemory id={memory.id} />
          </div>
        )}
      </article>
      <NavBar canPost={canWrite(me.role)} />
    </>
  );
}
