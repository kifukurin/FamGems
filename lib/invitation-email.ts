// The invitation email. Deliberately contains NO sign-in link: only the
// app's address, and instructions to sign in with a 6-digit code.
// (CLAUDE.md: "No sign-in links in any email.")

export type InvitationEmail = { subject: string; text: string; html: string };

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function invitationEmail(opts: {
  appName: string;
  familyName: string;
  role: "viewer" | "editor";
  appUrl: string; // e.g. https://example.app (no path)
  email: string;
  expiresOn: string; // e.g. "22 December 2026"
}): InvitationEmail {
  const can = opts.role === "editor"
    ? "see our photos and memories, and post your own"
    : "see our photos and memories";
  const subject = `You're invited to ${opts.familyName} on ${opts.appName}`;
  const steps = [
    `Open ${opts.appUrl}`,
    `Tap Sign in and enter this email address: ${opts.email}`,
    "We'll email you a 6-digit code. Type it in, and you're in.",
  ];
  const text = [
    `You've been invited to ${opts.familyName} on ${opts.appName}, our private family album, where you can ${can}.`,
    "",
    "To join:",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    `This invitation expires on ${opts.expiresOn}.`,
    "Tip: on a phone, add the page to your home screen to open it like an app.",
    "",
    "If you weren't expecting this, you can ignore this email.",
  ].join("\n");

  const e = {
    family: escape(opts.familyName),
    app: escape(opts.appName),
    url: escape(opts.appUrl),
    email: escape(opts.email),
    expires: escape(opts.expiresOn),
  };
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#292524">
<p>You've been invited to <strong>${e.family}</strong> on ${e.app}, our private family album, where you can ${can}.</p>
<p>To join:</p>
<ol>
<li>Open <a href="${e.url}">${e.url}</a></li>
<li>Tap <strong>Sign in</strong> and enter this email address: <strong>${e.email}</strong></li>
<li>We'll email you a 6-digit code. Type it in, and you're in.</li>
</ol>
<p>This invitation expires on ${e.expires}.<br>Tip: on a phone, add the page to your home screen to open it like an app.</p>
<p style="color:#78716c">If you weren't expecting this, you can ignore this email.</p>
</body></html>`;
  return { subject, text, html };
}
