"use client";
import { useActionState } from "react";
import { hourLabel } from "@/lib/reminder-email";
import { saveReminder, type ReminderState } from "./actions";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function ReminderForm({ enabled, hour, skip, email }: { enabled: boolean; hour: number; skip: boolean; email: string }) {
  const [state, action, pending] = useActionState<ReminderState, FormData>(saveReminder, {});
  return (
    // key: after saving, the page sends the saved values; showing a fresh form
    // with them keeps the boxes in step (React clears a form after sending it).
    <form key={`${enabled}-${hour}-${skip}`} action={action} className="flex flex-col gap-5 rounded-2xl bg-white p-5 shadow-sm">
      {/* What's saved right now, in words, so it's clear without reading the boxes. */}
      <p data-testid="reminder-now" className={`rounded-xl px-4 py-3 ${enabled ? "bg-green-50 text-green-900" : "bg-stone-100 text-stone-700"}`}>
        {enabled
          ? `On: you get a reminder around ${hourLabel(hour)} every day${skip ? ", except on days you've already posted" : ""}. It stays on until you switch it off.`
          : "Off: you don't get reminders. Tick the box below and tap Save to start."}
      </p>
      <label className="flex items-center gap-3 text-lg">
        <input type="checkbox" name="enabled" defaultChecked={enabled} className="h-6 w-6 accent-stone-800" />
        Email me a daily reminder to post
      </label>
      <label className="flex flex-col gap-1 text-stone-600">
        Around
        <select name="hour" defaultValue={hour}
          className="w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-stone-500">
          {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-3">
        <input type="checkbox" name="skip" defaultChecked={skip} className="h-6 w-6 accent-stone-800" />
        Skip it on days I&apos;ve already posted
      </label>
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      {state.message && <p role="status" className="text-green-800">{state.message}</p>}
      <button type="submit" disabled={pending}
        className="rounded-xl bg-stone-800 px-5 py-3 text-lg font-medium text-white disabled:opacity-50">
        {pending ? "Saving…" : "Save"}
      </button>
      <p className="text-sm text-stone-500">
        It goes to {email}, and arrives within about 15 minutes of the time you choose. Like every email from
        the app, it has no sign-in link. Only you can see this setting.
      </p>
    </form>
  );
}
