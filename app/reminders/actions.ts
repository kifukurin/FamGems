"use server";
import { refresh } from "next/cache";
import { canWrite, getMyFamily } from "@/lib/family";
import { hourLabel } from "@/lib/reminder-email";

export type ReminderState = { error?: string; message?: string; ok?: number };

// Saves the signed-in person's own reminder setting. The database checks
// again: you can only set your own, and only as an owner or editor.
export async function saveReminder(_prev: ReminderState, formData: FormData): Promise<ReminderState> {
  const me = await getMyFamily();
  if (!me?.familyId || !canWrite(me.role)) return { error: "Only people who can post get reminders." };
  const hour = Number(formData.get("hour"));
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return { error: "Please choose a time." };
  const values = {
    enabled: formData.get("enabled") === "on",
    hour,
    skip_if_posted: formData.get("skip") === "on",
  };

  const { data, error } = await me.supabase
    .from("reminder_settings").update(values).eq("user_id", me.userId).select("user_id");
  if (error) return { error: "Couldn't save. Please try again." };
  if (!data?.length) {
    const { error: insertError } = await me.supabase
      .from("reminder_settings").insert({ user_id: me.userId, family_id: me.familyId, ...values });
    if (insertError) return { error: "Couldn't save. Please try again." };
  }
  refresh();
  return {
    ok: Date.now(),
    message: values.enabled ? `Saved. You'll get a reminder around ${hourLabel(hour)} each day.` : "Saved. Reminders are off.",
  };
}
