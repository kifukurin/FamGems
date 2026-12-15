"use client";
import { useFormStatus } from "react-dom";
import { deleteMemory } from "../actions";

export function DeleteMemory({ id }: { id: string }) {
  return (
    <form
      action={deleteMemory}
      onSubmit={(e) => {
        if (!confirm("Delete this memory and its photos? This can't be undone in the app.")) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <DeleteButton />
    </form>
  );
}

function DeleteButton() {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className="text-red-700 underline disabled:opacity-50">
      {pending ? "Deleting…" : "Delete"}
    </button>
  );
}
