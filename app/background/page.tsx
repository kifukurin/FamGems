import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { canWrite, getMyFamily } from "@/lib/family";
import { NavBar } from "../nav-bar";
import { ThemePicker } from "./theme-picker";

export const metadata = { title: "Background" };

export default function BackgroundPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-8">
      <Link href="/more" className="text-stone-500 underline">← More</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Background</h1>
      <p className="text-stone-600">Pick a colour. It&apos;s just for you, on this phone or computer.</p>
      <ThemePicker />
      <Suspense fallback={null}>
        <Bar />
      </Suspense>
    </main>
  );
}

// Reads the login, so it runs per request (never cached).
async function Bar() {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId) redirect("/");
  return <NavBar canPost={canWrite(me.role)} />;
}
