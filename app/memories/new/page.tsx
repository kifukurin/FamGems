import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { today } from "@/lib/age";
import { canWrite, FAMILY_TIME_ZONE, getMyFamily } from "@/lib/family";
import { videosReady } from "@/lib/video-store";
import { MemoryForm } from "../memory-form";

export default function NewMemoryPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">New memory</h1>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        <NewMemory />
      </Suspense>
    </main>
  );
}

async function NewMemory() {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId || !canWrite(me.role)) redirect("/");
  const { data } = await me.supabase.from("children").select("id, name").order("birthdate");
  return <MemoryForm kids={data ?? []} today={today(FAMILY_TIME_ZONE)} videos={videosReady()} />;
}
