"use server";

/**
 * The two things a subject can do inside his window.
 *
 * There is no third one. There is no dismiss, no snooze, no "not now". The
 * window either closes because he spoke, or it closes on its own and that is
 * reported too.
 */

import { revalidatePath } from "next/cache";
import { DISCLOSURE_NOTE_MAX_LENGTH } from "@eri/protocol";

import { currentUserId } from "@/lib/auth";
import { resolveBySubject } from "@/lib/events";
import { checkForCrisis } from "@/lib/elerii/safety";
import type { ActionState } from "@/app/actions/covenant";

const REASONS: Record<string, string> = {
  NOT_FOUND: "That event does not exist.",
  NOT_YOURS: "That is not your event.",
  ALREADY_RESOLVED: "That event has already been settled.",
  WINDOW_EXPIRED: "The time ran out before this reached us, so it was not sent.",
  COVENANT_ENDED: "That covenant has ended. Nothing further is sent to him.",
  ILLEGAL: "That cannot be done to this event.",
};

export type ResolveState = ActionState & {
  /** Set when his words read as a crisis. Nothing has been sent yet. */
  crisis?: { message: string; note: string };
  /** The window ended before his answer arrived. Nothing he wrote was sent. */
  tooLate?: boolean;
};

/**
 * The tripwire runs before anything is recorded: a man who writes that he
 * cannot go on is shown people to call before anything else happens.
 *
 * It does not get to keep his words from his ally. It used to, and the window
 * then ran out behind the warning, so a man who reached for his friend at his
 * worst moment was reported to that friend as having said nothing. Once he has
 * seen the numbers he can send exactly what he wrote (`confirmed`).
 */
function stopForCrisis(formData: FormData, note: string): ResolveState | null {
  if (formData.get("confirmed") === "yes") return null;
  const check = checkForCrisis(note);
  return check.crisis ? { crisis: { message: check.response, note } } : null;
}

async function resolve(action: "DISCLOSE" | "CONTEST", formData: FormData): Promise<ResolveState> {
  const sentAt = new Date();
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const eventId = String(formData.get("eventId") ?? "");
  const note = String(formData.get("note") ?? "").slice(0, DISCLOSURE_NOTE_MAX_LENGTH);

  const stopped = stopForCrisis(formData, note);
  if (stopped) return stopped;

  const result = await resolveBySubject({ eventId, subjectId: userId, action, note, sentAt });
  if (!result.ok) {
    return { error: REASONS[result.reason] ?? "That did not work.", tooLate: result.reason === "WINDOW_EXPIRED" };
  }

  revalidatePath("/subject");
  revalidatePath("/ally");
  return { ok: true };
}

export async function discloseAction(_prev: ResolveState, formData: FormData): Promise<ResolveState> {
  return resolve("DISCLOSE", formData);
}

/**
 * Contest.
 *
 * This is not a dismissal and the form says so before he presses it. The event
 * becomes CONTESTED and the ally is told, labelled as contested.
 */
export async function contestAction(_prev: ResolveState, formData: FormData): Promise<ResolveState> {
  return resolve("CONTEST", formData);
}
