"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// The bar along the bottom of the screen: Home, Post (for people who can
// post) and More. It only shows links; each page still checks who you are.
export function NavBar({ canPost }: { canPost: boolean }) {
  const path = usePathname();
  const onMore = ["/more", "/children", "/reminders", "/family"].some((p) => path.startsWith(p));
  const tab = "flex w-20 flex-col items-center gap-0.5 rounded-full py-1.5 text-xs font-medium";
  const look = (active: boolean) => (active ? `${tab} text-brand` : `${tab} text-stone-500`);

  return (
    <>
      {/* Keeps the end of the page clear of the bar. */}
      <div aria-hidden className="h-[calc(6rem+env(safe-area-inset-bottom))] shrink-0" />
      <nav aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 mx-auto mb-[max(0.75rem,env(safe-area-inset-bottom))] flex w-[calc(100%-2rem)] max-w-sm items-center justify-around rounded-full bg-white/95 px-3 py-1.5 shadow-lg ring-1 ring-soft backdrop-blur">
        <Link href="/" className={look(!onMore)} aria-current={!onMore ? "page" : undefined}>
          <Icon d="M3 11.5 12 4l9 7.5M5.5 10v9.5h4.5v-5.5h4v5.5h4.5V10" />
          Home
        </Link>
        {canPost && (
          <Link href="/memories/new" aria-label="Post a memory"
            className="-mt-7 flex h-16 w-16 items-center justify-center rounded-full bg-brand text-white shadow-lg ring-4 ring-paper">
            <Icon d="M12 5v14M5 12h14" size={30} />
          </Link>
        )}
        <Link href="/more" className={look(onMore)} aria-current={onMore ? "page" : undefined}>
          <Icon d="M5 12h.01M12 12h.01M19 12h.01" bold />
          More
        </Link>
      </nav>
    </>
  );
}

function Icon({ d, size = 24, bold = false }: { d: string; size?: number; bold?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden
      strokeWidth={bold ? 3.5 : 2} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
