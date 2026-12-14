"use server";
import { refresh } from "next/cache";
import { canWrite, getMyFamily } from "@/lib/family";

export type FormState = { error?: string; ok?: number };

// Checks the form. Returns the cleaned values, or a message to show.
function read(formData: FormData): { name: string; birthdate: string } | string {
  const name = String(formData.get("name") ?? "").trim();
  const birthdate = String(formData.get("birthdate") ?? "");
  if (!name) return "Please enter a name.";
  if (name.length > 100) return "That name is too long.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate) || Number.isNaN(Date.parse(birthdate))) {
    return "Please choose a birthdate.";
  }
  const year = Number(birthdate.slice(0, 4));
  const thisYear = new Date().getUTCFullYear();
  if (year < thisYear - 100 || year > thisYear + 1) return "Please check the birthdate.";
  return { name, birthdate };
}

// Every action checks who is signed in. The database's privacy rules check
// again (only owners and editors may change children), so a request sent
// without this screen can't do more.
async function writer() {
  const me = await getMyFamily();
  if (!me?.familyId || !canWrite(me.role)) return null;
  return me;
}

export async function addChild(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await writer();
  if (!me) return { error: "Only the owner or an editor can add children." };
  const values = read(formData);
  if (typeof values === "string") return { error: values };

  const { error } = await me.supabase.from("children").insert({ family_id: me.familyId, ...values });
  if (error) return { error: "Couldn't save. Please try again." };
  refresh();
  return { ok: Date.now() };
}

export async function updateChild(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await writer();
  if (!me) return { error: "Only the owner or an editor can change this." };
  const id = String(formData.get("id") ?? "");
  const values = read(formData);
  if (typeof values === "string") return { error: values };

  const { data, error } = await me.supabase.from("children").update(values).eq("id", id).select("id");
  if (error || !data?.length) return { error: "Couldn't save. Please try again." };
  refresh();
  return { ok: Date.now() };
}

export async function removeChild(formData: FormData): Promise<void> {
  const me = await writer();
  if (!me) return;
  await me.supabase.from("children").delete().eq("id", String(formData.get("id") ?? ""));
  refresh();
}
