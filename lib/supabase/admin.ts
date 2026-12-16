import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./config";

// The server's admin connection, using the project's SECRET key. It ignores
// the privacy rules, so it's used for exactly these things. The first three
// only after the app has checked that the signed-in person is the owner:
//   * create the account for an invited email (Supabase sends no email),
//   * delete an account that no family uses any more,
//   * check whether an account still belongs to a family,
//   * and, from the hourly schedule only (app/api/reminders), read whose
//     daily reminder is due (public.claim_due_reminders).
// The key lives only in Vercel's server settings, never in the code or on
// phones. Returns null if the key isn't set up yet.
export function supabaseAdmin() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
