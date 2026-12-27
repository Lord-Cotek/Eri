"use server";

/**
 * The man himself: what he is called, what time it is where he is, and closing
 * his account.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { ActionState } from "@/app/actions/covenant";
import { deleteAccount } from "@/lib/account";
import { currentUserId } from "@/lib/auth";
import { cleanName } from "@/lib/covenant";
import { prisma } from "@/lib/prisma";
import { validTimeZone } from "@/lib/time";

export async function setNameAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const typed = String(formData.get("name") ?? "").trim();
  const name = cleanName(typed);
  if (typed && !name) return { error: "A name needs letters in it." };

  await prisma.user.update({ where: { id: userId }, data: { name } });
  revalidatePath("/settings");
  return { ok: true };
}

/**
 * Remember where he is, as his browser reports it.
 *
 * Called from the page rather than asked for on a form: the only use of it is
 * to say 01:14 when it was 01:14 where he is, and a man should not have to
 * configure that. Anything the runtime does not recognise as a zone is ignored.
 */
export async function setTimeZoneAction(zone: string): Promise<void> {
  const userId = await currentUserId();
  const timeZone = validTimeZone(typeof zone === "string" ? zone : undefined);
  if (!userId || !timeZone) return;

  const changed = await prisma.user.updateMany({
    where: { id: userId, OR: [{ timeZone: null }, { timeZone: { not: timeZone } }] },
    data: { timeZone },
  });
  if (changed.count > 0) revalidatePath("/", "layout");
}

export async function deleteAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const typed = String(formData.get("confirm") ?? "").trim().toUpperCase();
  if (typed !== "DELETE") return { error: 'Type "DELETE" to confirm.' };

  const result = await deleteAccount(userId);
  if (!result.ok) return { error: result.reason };

  redirect("/delete-account?done=1");
}
