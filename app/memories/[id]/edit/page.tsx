import { io } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { today } from "@/lib/age";
import { FAMILY_TIME_ZONE, getMyFamily } from "@/lib/family";
import { isUuid } from "@/lib/memory-input";
import { getMemory } from "@/lib/memories";
import { videosReady } from "@/lib/video-store";
import { MemoryForm } from "../../memory-form";

export default function EditMemoryPage({ params }: PageProps<"/memories/[id]/edit">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Edit memory</h1>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        {params.then(({ id }) => <EditMemory id={id} />)}
      </Suspense>
    </main>
  );
}

async function EditMemory({ id }: { id: string }) {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId) redirect("/");
  const memory = isUuid(id) ? await getMemory(me, id) : null;
  if (!memory) notFound();
  if (!memory.canEdit) redirect(`/memories/${id}`);
  const { data } = await me.supabase.from("children").select("id, name").order("birthdate");
  return (
    <MemoryForm
      kids={data ?? []}
      today={today(FAMILY_TIME_ZONE)}
      videos={videosReady()}
      memory={{
        id: memory.id,
        date: memory.date,
        note: memory.note,
        visibility: memory.visibility,
        childIds: memory.children.map((c) => c.id),
        photos: memory.photos.map((p) => ({ id: p.id, url: p.small, kind: p.kind, durationMs: p.durationMs })),
        voice: memory.voice,
        location: memory.location,
      }}
    />
  );
}
