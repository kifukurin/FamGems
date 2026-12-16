// The daily reminder email. Like every email the app sends, it has NO sign-in
// link: only the app's address. (CLAUDE.md: "No sign-in links in any email.")

export type ReminderEmail = { subject: string; text: string; html: string };

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function reminderEmail(opts: {
  appName: string;
  familyName: string;
  appUrl: string; // e.g. https://example.app (no path)
}): ReminderEmail {
  const subject = "A memory for today?";
  const text = [
    `Here's your daily reminder to add something to ${opts.familyName}: a photo, or just a line about today.`,
    "",
    `Open ${opts.appName} from your home screen (or go to ${opts.appUrl}) and tap Post a memory.`,
    "",
    "To change the time or stop these reminders, open Reminders in the app.",
  ].join("\n");

  const e = { family: escape(opts.familyName), app: escape(opts.appName), url: escape(opts.appUrl) };
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#292524">
<p>Here's your daily reminder to add something to <strong>${e.family}</strong>: a photo, or just a line about today.</p>
<p>Open ${e.app} from your home screen (or go to <a href="${e.url}">${e.url}</a>) and tap <strong>Post a memory</strong>.</p>
<p style="color:#78716c">To change the time or stop these reminders, open Reminders in the app.</p>
</body></html>`;
  return { subject, text, html };
}

// "8 pm", "12 noon", "12 midnight": how an hour is shown on the Reminders page.
export function hourLabel(hour: number): string {
  if (hour === 0) return "12 midnight";
  if (hour === 12) return "12 noon";
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}
