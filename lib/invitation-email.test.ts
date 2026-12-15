import { test } from "node:test";
import assert from "node:assert/strict";
import { invitationEmail } from "./invitation-email.ts";

const base = {
  appName: "TestApp", familyName: "The <Test> Family", role: "viewer" as const,
  appUrl: "https://app.example", email: "gran@example.test", expiresOn: "22 December 2026",
};

test("the invitation has no sign-in link, only the app's address", () => {
  const mail = invitationEmail(base);
  const links = [...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ["https://app.example"]);
  for (const part of [mail.text, mail.html]) {
    assert.ok(!/token|verify|otp|magic|confirm|redirect|\?/i.test(part.replace(/<!doctype html>/i, "")), "no sign-in link wording");
    assert.ok(part.includes("6-digit code"));
    assert.ok(part.includes("gran@example.test"));
    assert.ok(part.includes("22 December 2026"));
  }
});

test("names are made safe for the HTML version", () => {
  const mail = invitationEmail(base);
  assert.ok(mail.html.includes("The &lt;Test&gt; Family"));
  assert.ok(!mail.html.includes("<Test>"));
  assert.equal(mail.subject, "You're invited to The <Test> Family on TestApp");
});

test("says what the role allows", () => {
  assert.ok(invitationEmail(base).text.includes("see our photos and memories,") === false);
  assert.ok(invitationEmail({ ...base, role: "editor" }).text.includes("and post your own"));
});
