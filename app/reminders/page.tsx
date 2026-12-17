import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NavBar } from "../nav-bar";
import { canWrite, FAMILY_TIME_ZONE, getMyFamily } from "@/lib/family";
import { ReminderForm } from "./reminder-form";

export default function RemindersPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-8">
      <Link href="/more" className="text-stone-500 underline">← More</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Reminders</h1>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        <Reminders />
      </Suspense>
    </main>
  );
}

// Reads the login, so it runs per request (never cached).
async function Reminders() {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId || !canWrite(me.role)) redirect("/");
  const { data } = await me.supabase
    .from("reminder_settings").select("enabled, hour, skip_if_posted").eq("user_id", me.userId).maybeSingle();
  const zone = FAMILY_TIME_ZONE.split("/").pop()?.replace(/_/g, " ");
  return (
    <>
      <p className="text-stone-600">
        A gentle nudge by email, once a day, to add a photo or a line about the day. Times are {zone} time.
      </p>
      <ReminderForm enabled={data?.enabled ?? false} hour={data?.hour ?? 20}
        skip={data?.skip_if_posted ?? true} email={me.email} />
      <NavBar canPost />
    </>
  );
}
