import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { appName } from "@/lib/app-name";
import { supabaseServer } from "@/lib/supabase/server";
import { signOut } from "./actions";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-8 py-16 text-center">
      <Image src="/icon-192.png" alt="" width={96} height={96} className="rounded-3xl shadow-sm" priority />
      <h1 className="text-3xl font-semibold tracking-tight">{appName}</h1>
      <p className="max-w-xs text-lg leading-7 text-stone-600">
        A private home for our family&apos;s photos and memories.
      </p>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

// Reads the login from cookies, so it runs per request (never cached).
async function Account() {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email as string | undefined;

  if (!email) {
    return (
      <Link href="/login" className="rounded-xl bg-stone-800 px-6 py-3 text-lg font-medium text-white">
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-stone-600">Signed in as <strong>{email}</strong></p>
      <form action={signOut}>
        <button className="text-stone-500 underline">Sign out</button>
      </form>
    </div>
  );
}
