"use client";
import { useState } from "react";
import { EditChildForm } from "./child-form";

type Child = { id: string; name: string; birthdate: string };

const longDate = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function ChildCard({ child, age, canEdit }: { child: Child; age: string; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);

  return (
    <li className="rounded-2xl bg-white p-5 shadow-sm">
      {editing ? (
        <EditChildForm child={child} onDone={() => setEditing(false)} />
      ) : (
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xl font-semibold">{child.name}</p>
            <p className="text-lg text-stone-700">{age}</p>
            <p className="text-sm text-stone-500">Born {longDate(child.birthdate)}</p>
          </div>
          {canEdit && (
            <button type="button" onClick={() => setEditing(true)} className="text-stone-500 underline">
              Edit
            </button>
          )}
        </div>
      )}
    </li>
  );
}
