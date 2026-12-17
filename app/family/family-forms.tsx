"use client";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { cancelInvitation, changeRole, inviteMember, removeMember, renameMember, resendInvitation, type FamilyState } from "./actions";
import { MAX_NAME } from "@/lib/names";

const input =
  "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-stone-500";
const button = "rounded-xl bg-stone-800 px-5 py-3 text-lg font-medium text-white disabled:opacity-50";
const roleName: Record<string, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

export function InviteForm() {
  const [state, action, pending] = useActionState<FamilyState, FormData>(inviteMember, {});
  return (
    // key: a fresh, empty form after each successful invitation
    <form key={state.ok ?? 0} action={action} className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm">
      <label className="flex flex-col gap-1 text-stone-600">
        Email address
        <input name="email" type="email" required autoComplete="off" inputMode="email"
          placeholder="name@example.com" className={input} />
      </label>
      <label className="flex flex-col gap-1 text-stone-600">
        Name <span className="-mt-1 text-sm text-stone-500">optional, e.g. Grandma. The family sees it next to their reactions.</span>
        <input name="name" type="text" autoComplete="off" maxLength={MAX_NAME} className={input} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-stone-600">They can…</legend>
        <label className="flex items-center gap-3">
          <input type="radio" name="role" value="viewer" defaultChecked className="h-5 w-5 accent-stone-800" />
          <span><span className="text-lg">Viewer</span> <span className="text-sm text-stone-500">see Family memories</span></span>
        </label>
        <label className="flex items-center gap-3">
          <input type="radio" name="role" value="editor" className="h-5 w-5 accent-stone-800" />
          <span><span className="text-lg">Editor</span> <span className="text-sm text-stone-500">also see Private ones, and post</span></span>
        </label>
      </fieldset>
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      {state.message && <p role="status" className="text-green-800">{state.message}</p>}
      <button type="submit" disabled={pending} className={button}>{pending ? "Sending…" : "Send invitation"}</button>
      <p className="text-sm text-stone-500">They&apos;ll get an email telling them to open the app and sign in with a 6-digit code. It has no sign-in link.</p>
    </form>
  );
}

export function PendingRow({ id, email, role, status, name }: { id: string; email: string; role: string; status: string; name: string | null }) {
  const [state, resend, pending] = useActionState<FamilyState, FormData>(resendInvitation, {});
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
      <p className="break-all font-medium">{name ? <>{name} <span className="font-normal text-stone-500">({email})</span></> : email}</p>
      <p className="text-sm text-stone-500">{roleName[role]} · {status}</p>
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      {state.message && <p role="status" className="text-green-800">{state.message}</p>}
      <div className="flex gap-4">
        <form action={resend}>
          <input type="hidden" name="id" value={id} />
          <button disabled={pending} className="text-stone-700 underline disabled:opacity-50">{pending ? "Sending…" : "Send again"}</button>
        </form>
        <form action={cancelInvitation}
          onSubmit={(e) => { if (!confirm(`Cancel the invitation to ${email}?`)) e.preventDefault(); }}>
          <input type="hidden" name="id" value={id} />
          <Submit label="Cancel invitation" busy="Cancelling…" />
        </form>
      </div>
    </li>
  );
}

export function MemberRow({ userId, email, role, isMe, name }: { userId: string; email: string; role: string; isMe: boolean; name: string }) {
  const [state, change, changing] = useActionState<FamilyState, FormData>(changeRole, {});
  const [named, rename, renaming] = useActionState<FamilyState, FormData>(renameMember, {});
  const canManage = !isMe && role !== "owner";
  const next = role === "editor" ? "viewer" : "editor";
  const warning = next === "editor"
    ? `Make ${email} an editor? They'll also see Private memories and where memories happened, and can post.`
    : `Make ${email} a viewer? They'll only see Family memories, no places, and can't post or edit. Memories they posted stay.`;
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
      <span className="flex min-w-0 flex-col">
        <span className="break-all font-medium">{name || email}{isMe && <span className="font-normal text-stone-500"> (you)</span>}</span>
        {name && <span className="break-all text-sm text-stone-500">{email}</span>}
        <span className="text-sm text-stone-500">{roleName[role] ?? role}</span>
      </span>
      {/* key: after saving, show the saved name (React clears a form after sending it). */}
      <form key={name} action={rename} className="flex gap-2">
        <input type="hidden" name="userId" value={userId} />
        <input name="name" type="text" defaultValue={name} maxLength={MAX_NAME} aria-label={`Name for ${email}`}
          placeholder="Name, e.g. Grandma" autoComplete="off"
          className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 outline-none focus:border-stone-500" />
        <button disabled={renaming} className="shrink-0 rounded-xl border border-stone-300 px-4 py-2 text-stone-700 disabled:opacity-50">
          {renaming ? "Saving…" : "Save"}
        </button>
      </form>
      {named.error && <p role="alert" className="text-red-700">{named.error}</p>}
      {named.message && <p role="status" className="text-green-800">{named.message}</p>}
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      {state.message && <p role="status" className="text-green-800">{state.message}</p>}
      {canManage && (
        <div className="flex gap-4">
          <form action={change} onSubmit={(e) => { if (!confirm(warning)) e.preventDefault(); }}>
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="role" value={next} />
            <button disabled={changing} className="text-stone-700 underline disabled:opacity-50">
              {changing ? "Changing…" : `Make ${roleName[next].toLowerCase()}`}
            </button>
          </form>
          <form action={removeMember}
            onSubmit={(e) => { if (!confirm(`Remove ${email} from the family? They'll lose access straight away.`)) e.preventDefault(); }}>
            <input type="hidden" name="userId" value={userId} />
            <Submit label="Remove" busy="Removing…" />
          </form>
        </div>
      )}
    </li>
  );
}

function Submit({ label, busy }: { label: string; busy: string }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} className="shrink-0 text-red-700 underline disabled:opacity-50">{pending ? busy : label}</button>;
}
