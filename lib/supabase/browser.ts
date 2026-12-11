"use client";
import { createBrowserClient } from "@supabase/ssr";
import { supabaseKey, supabaseUrl } from "./config";

// Supabase connection for code running on the phone/browser.
export function supabaseBrowser() {
  return createBrowserClient(supabaseUrl, supabaseKey);
}
