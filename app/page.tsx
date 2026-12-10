import Image from "next/image";
import { appName } from "@/lib/app-name";

export default function Welcome() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-8 py-16 text-center">
      <Image src="/icon-192.png" alt="" width={96} height={96} className="rounded-3xl shadow-sm" priority />
      <h1 className="text-3xl font-semibold tracking-tight">{appName}</h1>
      <p className="max-w-xs text-lg leading-7 text-stone-600">
        A private home for our family&apos;s photos and memories.
      </p>
      <p className="text-sm text-stone-500">Coming soon. Sign-in arrives in the next step.</p>
    </main>
  );
}
