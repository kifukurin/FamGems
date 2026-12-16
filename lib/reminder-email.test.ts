import { test } from "node:test";
import assert from "node:assert/strict";
import { hourLabel, reminderEmail } from "./reminder-email.ts";

const base = { appName: "TestApp", familyName: "The <Test> Family", appUrl: "https://app.example" };

test("the reminder has no sign-in link, only the app's address", () => {
  const mail = reminderEmail(base);
  const links = [...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ["https://app.example"]);
  for (const part of [mail.text, mail.html]) {
    assert.ok(!/token|verify|otp|magic|confirm|redirect|code|\?/i.test(part.replace(/<!doctype html>/i, "")), "no sign-in link wording");
    assert.ok(part.includes("Post a memory"));
    assert.ok(part.includes("Reminders"), "says how to stop them");
  }
});

test("names are made safe for the HTML version", () => {
  const mail = reminderEmail(base);
  assert.ok(mail.html.includes("The &lt;Test&gt; Family"));
  assert.ok(!mail.html.includes("<Test>"));
  assert.ok(mail.text.includes("The <Test> Family"));
});

test("hourLabel reads naturally", () => {
  assert.equal(hourLabel(0), "12 midnight");
  assert.equal(hourLabel(7), "7 am");
  assert.equal(hourLabel(12), "12 noon");
  assert.equal(hourLabel(20), "8 pm");
  assert.equal(hourLabel(23), "11 pm");
});
