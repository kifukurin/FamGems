import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseKey, supabaseUrl } from "./config";

// Supabase connection for code running on the server, acting as the
// signed-in person (their login is read from cookies). Create a new one for
// every request; never share or cache it. Never wrap personal data in
// "use cache": one family member's data must never be served to another.
export async function supabaseServer() {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Pages can't set cookies; proxy.ts refreshes the login instead.
        }
      },
    },
  });
}
