"use server";

import { redirect } from "next/navigation";
import { chooseAccount, ownAccount, requireOwner } from "@/lib/server";

export async function switchAccount(form: FormData) {
  await requireOwner();
  await chooseAccount(ownAccount(form.get("account")).id);
  redirect("/"); // the page they were on may belong to the other account
}
