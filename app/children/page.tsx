import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NavBar } from "../nav-bar";
import { ageLabel, today } from "@/lib/age";
import { canWrite, FAMILY_TIME_ZONE, getMyFamily, type Child } from "@/lib/family";
import { ChildCard } from "./child-card";
import { AddChildForm } from "./child-form";

export default function ChildrenPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pt-8">
      <Link href="/more" className="text-stone-500 underline">← More</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Our children</h1>
      <Suspense fallback={<p className="text-stone-400">…</p>}>
        <Children />
      </Suspense>
    </main>
  );
}

// Reads the login and today's date, so it runs per request (never cached).
async function Children() {
  await io();
  const me = await getMyFamily();
  if (!me?.familyId) redirect("/");
  const { data } = await me.supabase.from("children").select("id, name, birthdate").order("birthdate", { ascending: true });
  const children = (data ?? []) as Child[];
  const on = today(FAMILY_TIME_ZONE);
  const editable = canWrite(me.role);
  return (
    <>
      {children.length === 0 && (
        <p className="text-stone-500">
          {editable ? "Add your children to see their ages on every memory." : "No children added yet."}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {children.map((child) => (
          <ChildCard key={child.id} child={child} age={ageLabel(child.birthdate, on)} canEdit={editable} />
        ))}
      </ul>
      {editable && <AddChildForm />}
      <NavBar canPost={editable} />
    </>
  );
}
