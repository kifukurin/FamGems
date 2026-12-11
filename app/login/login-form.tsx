"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

const input =
  "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-stone-500";
const button =
  "w-full rounded-xl bg-stone-800 px-4 py-3 text-lg font-medium text-white disabled:opacity-50";

export function LoginForm() {
  const router = useRouter();
  const [stage, setStage] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    // shouldCreateUser: false → an uninvited email never gets an account.
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false },
    });
    setBusy(false);
    // Only "too many requests" is shown. Any other error (e.g. "not
    // invited") is hidden, so this screen never reveals who is invited.
    if (error?.status === 429) {
      setError("Too many codes requested. Please wait a few minutes and try again.");
      return;
    }
    setStage("code");
  }

  async function checkCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabaseBrowser().auth.verifyOtp({
      email: email.trim(),
      token: code.trim(),
      type: "email",
    });
    setBusy(false);
    if (error) {
      setError("That code didn't work. Check it, or ask for a new one.");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  if (stage === "email") {
    return (
      <form onSubmit={sendCode} className="flex flex-col gap-4">
        <p className="text-center text-stone-600">Enter your email and we&apos;ll send you a 6-digit code.</p>
        <label className="sr-only" htmlFor="email">Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" inputMode="email"
          placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
        <button type="submit" disabled={busy} className={button}>{busy ? "Sending…" : "Send code"}</button>
        {error && <p role="alert" className="text-center text-red-700">{error}</p>}
      </form>
    );
  }

  return (
    <form onSubmit={checkCode} className="flex flex-col gap-4">
      <p className="text-center text-stone-600">
        If you&apos;ve been invited, a code is on its way to <strong>{email}</strong>. It expires in 10 minutes.
      </p>
      <label className="sr-only" htmlFor="code">6-digit code</label>
      <input id="code" name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}"
        maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        className={`${input} text-center text-2xl tracking-[0.4em]`} />
      <button type="submit" disabled={busy || code.length !== 6} className={button}>{busy ? "Checking…" : "Sign in"}</button>
      {error && <p role="alert" className="text-center text-red-700">{error}</p>}
      <button type="button" className="text-stone-500 underline" onClick={() => { setStage("email"); setCode(""); setError(""); }}>
        Use a different email or get a new code
      </button>
    </form>
  );
}
