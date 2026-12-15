import "server-only";

// Sends an email through Resend, from our own domain. The key and sender
// address are Vercel settings (RESEND_API_KEY, EMAIL_FROM), never in code.
// Logs nothing about the email's contents or recipient.
export async function sendEmail(to: string, mail: { subject: string; text: string; html: string }): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    if (process.env.NODE_ENV !== "production") {
      // Local development only: show the email in the terminal instead.
      console.log(`[dev email] to ${to}\nSubject: ${mail.subject}\n\n${mail.text}\n[/dev email]`);
      return true;
    }
    console.error("Email is not set up: RESEND_API_KEY or EMAIL_FROM is missing.");
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!res.ok) console.error(`Email not sent: Resend answered ${res.status}.`);
    return res.ok;
  } catch {
    console.error("Email not sent: couldn't reach Resend.");
    return false;
  }
}
