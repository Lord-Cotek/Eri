/**
 * Notification delivery.
 *
 * Two channels: an in-app record (always) and email (when SMTP is configured).
 * Push is a phase-2 concern and belongs with the native sentinels; the shape
 * here is already the shape a push payload would take.
 *
 * PRIVACY INVARIANT — read the templates below. Every one of them is a fixed
 * string interpolating a category *label*, a clock time, and a state. None of
 * them accepts content, and none of them can, because there is no content in
 * the system to pass. The one variable string that ever reaches an ally is the
 * subject's own disclosure note, which he wrote and chose to send.
 *
 * The other rule this module enforces: **the ally is told nothing during the
 * grace window.** Not that an event is pending, not a count, not a hint.
 * `recordResolutionForAlly` refuses to run on a PENDING event.
 */

import "server-only";

import type { NotificationKind, Prisma } from "@prisma/client";
import { ALLY_OUTCOME_COPY, EVENT_CATEGORY_LABELS, type EventCategory, type EventState, type GapReason } from "@eri/protocol";

import { sendMail } from "@/lib/mailer";
import { prisma } from "@/lib/prisma";
import { clockTime, dayAndTime, humanDuration, longDate, wentOnFor } from "@/lib/time";

type Db = Prisma.TransactionClient | typeof prisma;

export type NotifyInput = {
  userId: string;
  kind: NotificationKind;
  body: string;
  eventId?: string;
  covenantId?: string;
  digestId?: string;
  /** Subject line if this goes out by email. Defaults to a neutral one. */
  subject?: string;
};

/** A recorded notification whose email has not been attempted yet. */
export type Delivery = { notificationId: string; to: string; subject: string; text: string } | null;

/* ------------------------------------------------------------------ */
/* Delivery                                                            */
/* ------------------------------------------------------------------ */

/**
 * Delivery is `lib/mailer.ts`'s problem — Resend or SMTP, decided there.
 * This module's job is the record and the copy.
 */

/**
 * Write the in-app record, inside whatever transaction the caller is in.
 *
 * Kept apart from the email because an email is a network call: made inside a
 * transaction, a slow mail server holds the transaction open until the database
 * gives up on it — and rolls back the very thing the man was just emailed
 * about. Record inside, `deliver` after the commit.
 */
export async function recordNotification(db: Db, input: NotifyInput): Promise<Delivery> {
  const record = await db.notification.create({
    data: {
      userId: input.userId,
      kind: input.kind,
      body: input.body,
      eventId: input.eventId ?? null,
      covenantId: input.covenantId ?? null,
      digestId: input.digestId ?? null,
    },
  });

  const user = await db.user.findUnique({ where: { id: input.userId }, select: { email: true } });
  if (!user?.email) return null;
  return { notificationId: record.id, to: user.email, subject: input.subject ?? "Ẹ̀rí", text: input.body };
}

/** Try to email recorded notifications. Returns whether every one was accepted. */
export async function deliver(...deliveries: Delivery[]): Promise<boolean> {
  const results = await Promise.all(
    deliveries.map(async (delivery) => {
      if (!delivery) return false;
      const sent = await sendMail({ to: delivery.to, subject: delivery.subject, text: delivery.text });
      if (sent) {
        await prisma.notification.updateMany({
          where: { id: delivery.notificationId },
          data: { emailedAt: new Date() },
        });
      }
      return sent;
    }),
  );
  return results.every(Boolean);
}

/**
 * Record a notification and try to deliver it.
 *
 * The in-app record is written first and is the source of truth — email is
 * best-effort. A man is never left without the record because a mail server
 * was down.
 *
 * Returns whether a mail transport accepted the message. Most callers ignore
 * it; the invitation does not, because a subject waiting on an invitation that
 * silently failed is worse off than one told it failed.
 */
export async function notify(input: NotifyInput): Promise<boolean> {
  return deliver(await recordNotification(prisma, input));
}

/* ------------------------------------------------------------------ */
/* Templates — the complete set of things Ẹ̀rí ever says                */
/* ------------------------------------------------------------------ */

export type GapFacts = {
  reason: GapReason;
  startedAt: Date;
  endedAt: Date | null;
  usedMinutes: number | null;
  /** Whether the ally has already heard of this one. */
  toldBefore: boolean;
};

const minutesOf = (minutes: number) => humanDuration(Math.max(1, minutes) * 60_000);

export const COPY = {
  /** To the SUBJECT, and nobody else, the moment an event lands. */
  eventPending(occurredAt: Date, windowMinutes: number, zone: string): string {
    return [
      `Something was flagged at ${clockTime(occurredAt, zone)}.`,
      "",
      "Do you want to tell him yourself?",
      "",
      `You have ${windowMinutes} minutes. Nothing has been sent to him.`,
    ].join("\n");
  },

  /** To the ALLY, only once the event has resolved. */
  eventResolved(
    state: Exclude<EventState, "PENDING">,
    category: EventCategory,
    occurredAt: Date,
    zone: string,
    lastSeenAt?: Date | null,
  ): string {
    const lasted = wentOnFor({ occurredAt, lastSeenAt: lastSeenAt ?? null });
    return [
      ALLY_OUTCOME_COPY[state],
      "",
      `${EVENT_CATEGORY_LABELS[category]} — ${clockTime(occurredAt, zone)}, ${longDate(occurredAt, zone)}.`,
      ...(lasted ? [lasted] : []),
    ].join("\n");
  },

  /** To the SUBJECT, before anything has happened. The intervention belongs here. */
  antecedentNudge(observation: string): string {
    return observation;
  },

  /**
   * To the ALLY, when the phone says that it was in use and was not seen.
   *
   * Once while it lasts and once when it is over, or only the second if the phone
   * could not say so before. Plain about what Ẹ̀rí does not know: there are
   * ordinary reasons, and he is the one to ask.
   */
  gap(gap: GapFacts, deviceLabel: string, now: Date, zone: string): { subject: string; body: string } {
    // On his clock, and with the day only when it is not today's.
    const at = (date: Date) =>
      longDate(date, zone) === longDate(now, zone) ? clockTime(date, zone) : dayAndTime(date, zone);
    const used = minutesOf(gap.usedMinutes ?? 0);
    const from = at(gap.startedAt);

    if (!gap.endedAt) {
      switch (gap.reason) {
        case "OFF":
          return {
            subject: "Ẹ̀rí — it is switched off",
            body: [
              `Ẹ̀rí has been switched off on ${deviceLabel} since ${from}, and the phone is in use.`,
              "",
              "It sees nothing until it is on again. It is a switch in the phone's settings. There can be an ordinary reason: some bank apps do not open while it is on.",
              "You will be told when it is on again, and how long it was off.",
            ].join("\n"),
          };
        case "STOPPED":
          return {
            subject: "Ẹ̀rí — it was stopped",
            body: [
              `Ẹ̀rí was stopped on ${deviceLabel} at ${from}. It has been opened since, and it cannot see the screen yet.`,
              "",
              "An app is stopped in the phone's settings. While it is stopped nothing of it runs, so it cannot say whether the phone was in use.",
              "You will be told when it can see again.",
            ].join("\n"),
          };
        case "BLOCKED":
          return {
            subject: "Ẹ̀rí — it cannot see",
            body: [
              `Ẹ̀rí is switched on on ${deviceLabel}, but the phone has given it nothing to look at since ${from}.`,
              "",
              "That is most likely a fault in the phone or in Ẹ̀rí, and not something he did. Turning the phone off and on again may mend it.",
            ].join("\n"),
          };
        case "HIDDEN":
          return {
            subject: "Ẹ̀rí — a hidden screen",
            body: [
              `${deviceLabel} has been used for ${used} on screens that hide themselves from Ẹ̀rí, since ${from}.`,
              "",
              "A private browser tab does that. So do bank apps, passwords and some films. Ẹ̀rí cannot tell which.",
            ].join("\n"),
          };
      }
    }

    const until = at(gap.endedAt);
    const long = humanDuration(gap.endedAt.getTime() - gap.startedAt.getTime());
    // The phone could not say it at the time: it had no connection, or no app to say it.
    const late = gap.toldBefore || gap.reason === "STOPPED" ? [] : ["", "The phone could not tell you at the time."];
    switch (gap.reason) {
      case "OFF":
        return {
          subject: "Ẹ̀rí — it is on again",
          body: [
            `Ẹ̀rí is on again on ${deviceLabel}. It was off from ${from} to ${until}, which is ${long}.`,
            "",
            `The phone was in use for ${used} of that. Ẹ̀rí does not know what for.`,
            ...late,
          ].join("\n"),
        };
      case "STOPPED":
        return {
          subject: "Ẹ̀rí — it can see again",
          body: [
            `Ẹ̀rí was stopped on ${deviceLabel} from ${from} to ${until}, which is ${long}. It can see again now.`,
            "",
            "While an app is stopped nothing of it runs, so it cannot say whether the phone was in use.",
          ].join("\n"),
        };
      case "BLOCKED":
        return {
          subject: "Ẹ̀rí — it can see again",
          body: [
            `Ẹ̀rí can see the screen of ${deviceLabel} again. It could not from ${from} to ${until}, and the phone was in use for ${used} of that.`,
            ...late,
          ].join("\n"),
        };
      case "HIDDEN":
        return {
          subject: "Ẹ̀rí — the hidden screen is over",
          body: [
            `${deviceLabel} was used for ${used} on screens that hide themselves from Ẹ̀rí, between ${from} and ${until}.`,
            "",
            "A private browser tab does that. So do bank apps, passwords and some films. Ẹ̀rí cannot tell which.",
            ...late,
          ].join("\n"),
        };
    }
  },
  /** To the ALLY, when a device stops speaking. Silence is the loudest signal. */
  silenceAlert(deviceLabel: string, sinceMs: number): string {
    return [
      `${deviceLabel} has not reported in for ${humanDuration(sinceMs)}.`,
      "",
      "That may be a flat battery, a lost phone, or the app being gone.",
      "Ẹ̀rí cannot tell which. It can only tell you it went quiet.",
    ].join("\n");
  },

  /** To the ALLY, when a device checks in but has not been able to look. */
  notWatchingAlert(deviceLabel: string, sinceMs: number): string {
    return [
      `${deviceLabel} is checking in, but Ẹ̀rí has not been able to see its screen for ${humanDuration(sinceMs)}.`,
      "",
      "Android makes him allow it again after a restart, and on newer phones after every lock. He may not have got to it, or he may have chosen not to.",
      "Ẹ̀rí cannot tell which. It can only tell you that it cannot see.",
    ].join("\n");
  },

  /**
   * Usually the first thing an ally ever reads about Ẹ̀rí, and often from
   * someone who has never heard of it. It has to say what he is being asked
   * for, and what will happen when he opens the link.
   */
  covenantInvited(subjectName: string, url: string): string {
    return [
      `${subjectName} has asked you to be his ally.`,
      "",
      "Ẹ̀rí is an accountability covenant between two men. He installed it on himself, and he chose you.",
      "",
      "Being an ally means agreeing to be told things — when he came forward himself, when he did not, and when a device goes quiet. You will never be shown what he saw, because nobody has it.",
      "",
      "Read the terms before you sign. You can decline, and he will simply be told that you did.",
      "",
      url,
      "",
      "The link will ask for your email and sign you in. You do not need an account first.",
    ].join("\n");
  },

  covenantActivated(otherName: string): string {
    return `The covenant with ${otherName} is active.`;
  },

  /** Consent is revocable, but never silently. */
  covenantRevoked(subjectName: string): string {
    return [
      `${subjectName} has ended the covenant.`,
      "",
      "He is within his rights to do that at any time, and you are being told because he did.",
      "No further events will reach you.",
    ].join("\n");
  },

  /** An ally stepping down. The subject is told in the same moment. */
  allySteppedDown(allyName: string): string {
    return `${allyName} has stepped down as your ally.`;
  },

  /**
   * To the ALLY. A retired device never goes silent — it has stopped being
   * expected — so without this, retiring one would be a way to leave quietly.
   */
  deviceRetired(subjectName: string, deviceLabel: string, remaining: number): string {
    return [
      `${subjectName} retired a device: ${deviceLabel}. It will not report again.`,
      "",
      remaining === 0
        ? "None of his devices is reporting now. Until he adds one, nothing can reach you."
        : `${remaining} of his devices ${remaining === 1 ? "is" : "are"} still registered.`,
    ].join("\n");
  },

  covenantDeclined(allyName: string): string {
    return `${allyName} declined the covenant.`;
  },

  graceWindowChanged(subjectName: string, minutes: number): string {
    return `${subjectName} changed his grace window to ${minutes} minutes. You are told when it changes.`;
  },

  /** The whole of the ally's reply surface, sent back to the subject verbatim. */
  allyAck(allyName: string): string {
    return `${allyName}: "I saw it. I'm still here."`;
  },

  digestReady(): string {
    return "This week's digest is ready, with one question to bring him.";
  },
} as const;

/* ------------------------------------------------------------------ */
/* Guarded helpers                                                     */
/* ------------------------------------------------------------------ */

const KIND_FOR_STATE: Record<Exclude<EventState, "PENDING">, NotificationKind> = {
  DISCLOSED: "EVENT_DISCLOSED",
  CONTESTED: "EVENT_CONTESTED",
  LAPSED: "EVENT_LAPSED",
};

/**
 * Record, for the ally, that an event resolved.
 *
 * This is the *only* path by which an event reaches an ally. It throws on a
 * PENDING event rather than returning quietly, so a future caller that gets the
 * ordering wrong fails loudly in development instead of leaking a pending
 * event into the ally's view.
 *
 * Written in the caller's transaction, alongside the resolution itself, so an
 * event can never be marked as reported without the report existing. The caller
 * passes what it returns to `deliver` once that transaction has committed.
 */
export async function recordResolutionForAlly(
  db: Db,
  input: {
    allyId: string | null;
    eventId: string;
    covenantId: string;
    state: EventState;
    category: EventCategory;
    occurredAt: Date;
    lastSeenAt?: Date | null;
    /** The subject's zone: a late hour is late where he is. */
    zone: string;
    disclosureNote?: string | null;
  },
): Promise<Delivery> {
  if (input.state === "PENDING") {
    throw new Error("recordResolutionForAlly called on a PENDING event — the ally sees nothing during the window");
  }
  if (!input.allyId) return null;

  const outcome = COPY.eventResolved(input.state, input.category, input.occurredAt, input.zone, input.lastSeenAt);
  const body = input.disclosureNote ? `${outcome}\n\nHe wrote:\n"${input.disclosureNote}"` : outcome;

  return recordNotification(db, {
    userId: input.allyId,
    kind: KIND_FOR_STATE[input.state],
    body,
    eventId: input.eventId,
    covenantId: input.covenantId,
    subject: "Ẹ̀rí — an event resolved",
  });
}
