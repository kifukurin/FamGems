import { timingSafeEqual } from "node:crypto";
import { appName } from "@/lib/app-name";
import { FAMILY_TIME_ZONE } from "@/lib/family";
import { reminderEmail } from "@/lib/reminder-email";
import { sendEmail } from "@/lib/send-email";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Sends the daily reminder emails that are due this hour. Called once an hour
// by Vercel's schedule (vercel.json, "daily-reminders"), which proves itself
// with the CRON_SECRET password. Anyone else gets "401" and nothing happens.
// Logs and answers with counts only, never who was emailed.

function fromScheduler(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// The address shown in the email: the app's main (production) address.
function appUrl(request: Request): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : new URL(request.url).origin;
}

export async function POST(request: Request) {
  if (!fromScheduler(request)) return new Response("Unauthorized", { status: 401 });
  const admin = supabaseAdmin();
  if (!admin) return Response.json({ error: "not set up" }, { status: 500 });

  // Marks each due reminder as sent and returns who to email, in one step,
  // so a repeated run can never send the same reminder twice.
  const { data, error } = await admin.rpc("claim_due_reminders", { tz: FAMILY_TIME_ZONE });
  if (error) {
    console.error("Reminders: couldn't read who is due.");
    return Response.json({ error: "database" }, { status: 500 });
  }
  const due = (data ?? []) as { email: string; family_name: string }[];
  let sent = 0;
  for (const r of due) {
    if (await sendEmail(r.email, reminderEmail({ appName, familyName: r.family_name, appUrl: appUrl(request) }))) sent++;
  }
  console.log(`Reminders: ${due.length} due, ${sent} sent.`);
  return Response.json({ due: due.length, sent }, { status: sent === due.length ? 200 : 500 });
}
