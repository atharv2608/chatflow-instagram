import { newDraft } from "@/lib/automations";
import { db, requireOwner } from "@/lib/server";
import { DefaultsForm } from "./form";

export const metadata = { title: "Default Texts" };
export const unstable_dynamicStaleTime = 0; // never edit a remembered copy: saving it could undo a newer change

export default async function DefaultsPage() {
  await requireOwner();
  return <DefaultsForm initial={await newDraft(db)} />;
}
