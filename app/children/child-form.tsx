"use client";
import { useActionState, useState } from "react";
import { addChild, removeChild, updateChild, type FormState } from "./actions";

const input =
  "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-stone-500";
const button =
  "rounded-xl bg-stone-800 px-5 py-3 text-lg font-medium text-white disabled:opacity-50";

type Child = { id: string; name: string; birthdate: string };

function Fields({ child, idPrefix }: { child?: Child; idPrefix: string }) {
  return (
    <>
      <label className="flex flex-col gap-1 text-left text-stone-600" htmlFor={`${idPrefix}-name`}>
        Name
        <input id={`${idPrefix}-name`} name="name" required maxLength={100} autoComplete="off"
          defaultValue={child?.name} className={input} />
      </label>
      <label className="flex flex-col gap-1 text-left text-stone-600" htmlFor={`${idPrefix}-birthdate`}>
        Birthdate
        <input id={`${idPrefix}-birthdate`} name="birthdate" type="date" required
          defaultValue={child?.birthdate} className={input} />
      </label>
    </>
  );
}

export function AddChildForm() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, data) => {
    const result = await addChild(prev, data);
    if (result.ok) setOpen(false);
    return result;
  }, {});

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${button} w-full`}>
        Add a child
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm">
      <Fields idPrefix="new" />
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className={`${button} flex-1`}>{pending ? "Saving…" : "Save"}</button>
        <button type="button" onClick={() => setOpen(false)} className="px-3 text-stone-500 underline">Cancel</button>
      </div>
    </form>
  );
}

export function EditChildForm({ child, onDone }: { child: Child; onDone: () => void }) {
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, data) => {
    const result = await updateChild(prev, data);
    if (result.ok) onDone();
    return result;
  }, {});

  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={child.id} />
        <Fields child={child} idPrefix={child.id} />
        {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
        <div className="flex gap-3">
          <button type="submit" disabled={pending} className={`${button} flex-1`}>{pending ? "Saving…" : "Save"}</button>
          <button type="button" onClick={onDone} className="px-3 text-stone-500 underline">Cancel</button>
        </div>
      </form>
      <form
        action={removeChild}
        onSubmit={(e) => {
          if (!confirm(`Remove ${child.name}? Their memories stay, but they won't be tagged in them any more.`)) {
            e.preventDefault();
          }
        }}
      >
        <input type="hidden" name="id" value={child.id} />
        <button type="submit" className="text-red-700 underline">Remove {child.name}</button>
      </form>
    </div>
  );
}
