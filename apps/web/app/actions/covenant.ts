"use server";

/**
 * Covenant mutations.
 *
 * Every action re-derives the acting user from the session. Nothing here trusts
 * an id that arrived in a form field.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { GRACE_WINDOW_MAX_MINUTES, GRACE_WINDOW_MIN_MINUTES } from "@eri/protocol";

import { currentUserId } from "@/lib/auth";
import {
  acceptCovenant,
  clampGraceWindow,
  cleanName,
  createCovenant,
  declineCovenant,
  displayName,
  issuePairingCode,
  resendInvite,
  retireDevice,
  revokeCovenant,
  sendInvite,
  subjectCovenant,
  withdrawInvite,
} from "@/lib/covenant";
import { COPY, notify } from "@/lib/notify";
import { prisma } from "@/lib/prisma";
import { LIMITS, takeOne } from "@/lib/rate-limit";

export type ActionState = { error?: string; ok?: boolean; value?: string };

/**
 * What an error is allowed to say. Our own sentences are written to be read;
 * anything from the database or the network is not, and says too much.
 */
function sentence(error: unknown, fallback: string): string {
  if (error instanceof Error && error.constructor === Error) return error.message;
  console.error("[covenant]", error);
  return fallback;
}

/** Keep the name he gave on the form, if he gave one. */
async function keepName(userId: string, formData: FormData): Promise<void> {
  const name = cleanName(String(formData.get("name") ?? ""));
  if (name) await prisma.user.update({ where: { id: userId }, data: { name } });
}

export async function createCovenantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const agreed = formData.get("agree") === "on";
  if (!agreed) return { error: "You have to read and sign the terms before a covenant exists." };

  const allyEmail = String(formData.get("allyEmail") ?? "").trim().toLowerCase();
  const grace = Number(formData.get("graceWindowMinutes") ?? 30);

  if (!allyEmail || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(allyEmail)) {
    return { error: "Give the email address of the man you are asking." };
  }

  const allowed = await takeOne(LIMITS.invite, userId);
  if (!allowed.ok) return { error: "You have sent a lot of invitations today. Try again tomorrow." };

  try {
    await keepName(userId, formData);
    const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    if (me?.email?.toLowerCase() === allyEmail) return { error: "A man cannot be his own ally." };
    const covenant = await createCovenant({ subjectId: userId, allyEmail, graceWindowMinutes: grace });
    await sendInvite(covenant, displayName(me));
  } catch (error) {
    return { error: sentence(error, "Could not start the covenant.") };
  }

  revalidatePath("/subject");
  redirect("/subject");
}

/**
 * Send the invitation again.
 *
 * Same token, so an invitation already sitting in an inbox keeps working.
 */
export async function resendInviteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const allowed = await takeOne(LIMITS.invite, userId);
  if (!allowed.ok) return { error: "That is enough emails for one day. Send him the link below yourself." };

  try {
    const delivered = await resendInvite({
      covenantId: String(formData.get("covenantId") ?? ""),
      subjectId: userId,
    });
    revalidatePath("/subject");
    return delivered
      ? { ok: true }
      : { error: "It could not be sent. Send him the link below yourself." };
  } catch (error) {
    return { error: sentence(error, "Could not send it.") };
  }
}

/** Take back an unanswered invitation, so he can ask somebody else. */
export async function withdrawInviteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  try {
    await withdrawInvite({ covenantId: String(formData.get("covenantId") ?? ""), subjectId: userId });
  } catch (error) {
    return { error: sentence(error, "Could not withdraw it.") };
  }

  revalidatePath("/subject");
  redirect("/covenant/new");
}

export async function acceptCovenantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const token = String(formData.get("token") ?? "");
  if (formData.get("agree") !== "on") {
    return { error: "You have to read and sign the terms before you are anybody's ally." };
  }

  await keepName(userId, formData);
  const result = await acceptCovenant({ token, allyId: userId });
  if (!result.ok) return { error: result.reason };

  revalidatePath("/ally");
  redirect("/ally");
}

export async function declineCovenantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const result = await declineCovenant({ token: String(formData.get("token") ?? ""), allyId: userId });
  if (!result.ok) return { error: result.reason };

  redirect("/ally?declined=1");
}

/**
 * End the covenant.
 *
 * The confirmation copy on /settings states the notification before the button
 * is pressed, and `revokeCovenant` sends it in the same transaction. There is
 * no arrangement of these two facts under which a man ends this quietly.
 */
export async function revokeCovenantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const covenantId = String(formData.get("covenantId") ?? "");
  const typed = String(formData.get("confirm") ?? "").trim().toUpperCase();
  if (typed !== "END IT") return { error: 'Type "END IT" to confirm.' };

  try {
    await revokeCovenant({ covenantId, actorId: userId });
  } catch (error) {
    return { error: sentence(error, "Could not end the covenant.") };
  }

  revalidatePath("/settings");
  revalidatePath("/subject");
  revalidatePath("/ally");
  return { ok: true };
}

/** Changing the grace window notifies the ally. That is stated on the form too. */
export async function setGraceWindowAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const requested = Number(formData.get("graceWindowMinutes"));
  if (!Number.isFinite(requested) || requested < GRACE_WINDOW_MIN_MINUTES || requested > GRACE_WINDOW_MAX_MINUTES) {
    return { error: `Choose between ${GRACE_WINDOW_MIN_MINUTES} and ${GRACE_WINDOW_MAX_MINUTES} minutes.` };
  }

  const covenant = await subjectCovenant(userId);
  if (!covenant) return { error: "You are not the subject of an open covenant." };

  const minutes = clampGraceWindow(requested);
  if (minutes === covenant.graceWindowMinutes) return { ok: true, value: "unchanged" };

  await prisma.covenant.update({ where: { id: covenant.id }, data: { graceWindowMinutes: minutes } });

  if (covenant.allyId) {
    const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    await notify({
      userId: covenant.allyId,
      kind: "GRACE_WINDOW_CHANGED",
      body: COPY.graceWindowChanged(displayName(me), minutes),
      covenantId: covenant.id,
      subject: "Ẹ̀rí — the grace window changed",
    });
  }

  revalidatePath("/settings");
  return { ok: true };
}

/**
 * Mint a pairing code for a new device.
 *
 * Shown once, in his own browser, valid for fifteen minutes, single-use. It is
 * never emailed — an emailed pairing code is a pairing code in somebody else's
 * inbox.
 */
export async function issuePairingCodeAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const covenant = await subjectCovenant(userId);
  if (!covenant) return { error: "Start a covenant before adding a device." };
  if (covenant.status !== "ACTIVE") return { error: "Your ally has not signed yet." };

  const allowed = await takeOne(LIMITS.pairingCode, userId);
  if (!allowed.ok) return { error: "That is a lot of codes. Use the last one, or try again in an hour." };

  const { code } = await issuePairingCode(covenant.id);
  revalidatePath("/devices");
  return { ok: true, value: code };
}

/** Retiring a device tells the ally. That is stated beside the button too. */
export async function retireDeviceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  try {
    await retireDevice({ deviceId: String(formData.get("deviceId") ?? ""), subjectId: userId });
  } catch (error) {
    return { error: sentence(error, "Could not retire it.") };
  }

  revalidatePath("/devices");
  return { ok: true };
}
