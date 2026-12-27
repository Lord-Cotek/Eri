/**
 * The event lifecycle, applied to the database.
 *
 * `packages/protocol/src/state-machine.ts` decides whether a transition is
 * legal; this module performs it. Keeping those apart means the rule ("a
 * disclosure after the window does not count") is stated once, in a file the
 * native clients also read.
 *
 * The ordering rule every function here obeys: **the ally is notified only
 * after the event has reached a resolved state, and never before.**
 */

import "server-only";

import type { EventState } from "@eri/protocol";
import { DISCLOSURE_NOTE_MAX_LENGTH, LAPSE_AFTER_MS, applyAction, lapseDueAt, windowExpiryFrom } from "@eri/protocol";
import { Prisma, type EventCategory } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { COPY, deliver, notify, recordResolutionForAlly } from "@/lib/notify";
import { zoneOf } from "@/lib/time";

export type RecordEventInput = {
  deviceId: string;
  covenantId: string;
  subjectId: string;
  occurredAt: Date;
  category: EventCategory;
  confidence: number;
  classifierVersion: string;
  graceWindowMinutes: number;
  nonce: string;
  signature: string;
  eventKey?: string;
  lastSeenAt?: Date;
};

type RecordedEvent = { id: string; windowExpiresAt: Date; state: EventState };

/**
 * Accept an event from a sentinel.
 *
 * The window runs from `receivedAt`, not `occurredAt`. A device that was
 * offline for six hours must not hand its owner an already-expired window — he
 * would be reported for failing to answer a question nobody had asked him yet.
 *
 * An event the device has already told us about returns the first answer: the
 * same id and the same window, and he is not asked twice. If it is told that it
 * went on, that is written down, and it hears how the event stands by now.
 */
export async function recordEvent(input: RecordEventInput): Promise<RecordedEvent> {
  const receivedAt = new Date();
  const windowExpiresAt = windowExpiryFrom(receivedAt, input.graceWindowMinutes);

  const known = input.eventKey ? await eventByKey(input.deviceId, input.eventKey) : null;
  if (known) return wentOn(known, input.lastSeenAt);

  const event = await prisma.event
    .create({
    data: {
      deviceId: input.deviceId,
      covenantId: input.covenantId,
      occurredAt: input.occurredAt,
      receivedAt,
      category: input.category,
      confidence: input.confidence,
      classifierVersion: input.classifierVersion,
      state: "PENDING",
      windowExpiresAt,
      nonce: input.nonce,
      signature: input.signature,
      eventKey: input.eventKey ?? null,
      lastSeenAt: input.lastSeenAt && input.lastSeenAt > input.occurredAt ? input.lastSeenAt : null,
    },
  })
    .catch(async (error: unknown) => {
      // Two copies arrived together, and the other one was first.
      const other =
        input.eventKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
          ? await eventByKey(input.deviceId, input.eventKey)
          : null;
      if (!other) throw error;
      return { ...other, known: true as const };
    });
  if ("known" in event) return wentOn(event, input.lastSeenAt);

  const subject = await prisma.user.findUnique({ where: { id: input.subjectId }, select: { timeZone: true } });

  // The subject, and nobody else. This is the whole inversion.
  await notify({
    userId: input.subjectId,
    kind: "EVENT_PENDING",
    body: COPY.eventPending(input.occurredAt, input.graceWindowMinutes, zoneOf(subject)),
    eventId: event.id,
    covenantId: input.covenantId,
    subject: "Ẹ̀rí — do you want to tell him yourself?",
  });

  return { id: event.id, windowExpiresAt, state: "PENDING" };
}

/** Until when it went on. Only ever later, and never past his answer: what follows that is another event. */
async function wentOn(event: RecordedEvent & { resolvedAt: Date | null }, until?: Date): Promise<RecordedEvent> {
  if (until) {
    const lastSeenAt = new Date(Math.min(until.getTime(), (event.resolvedAt ?? new Date()).getTime()));
    await prisma.event.updateMany({
      where: { id: event.id, occurredAt: { lt: lastSeenAt }, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: lastSeenAt } }] },
      data: { lastSeenAt },
    });
  }
  return { id: event.id, windowExpiresAt: event.windowExpiresAt, state: event.state };
}

function eventByKey(deviceId: string, eventKey: string) {
  return prisma.event.findUnique({
    where: { deviceId_eventKey: { deviceId, eventKey } },
    select: { id: true, windowExpiresAt: true, state: true, resolvedAt: true },
  });
}

export type ResolveOutcome =
  | { ok: true; state: EventState }
  | { ok: false; reason: "NOT_FOUND" | "NOT_YOURS" | "ALREADY_RESOLVED" | "WINDOW_EXPIRED" | "COVENANT_ENDED" | "ILLEGAL" };

/**
 * The subject speaks first, or contests.
 *
 * `note` is his own words and the only free text that ever reaches the ally.
 * Contesting does not take an event out of the record — CONTESTED is reported,
 * labelled as contested. There is no escape hatch.
 *
 * `sentAt` is when his answer reached the server, not when it was looked at: a
 * slow lookup must not turn an answer given in time into a late one.
 */
export async function resolveBySubject(input: {
  eventId: string;
  subjectId: string;
  action: "DISCLOSE" | "CONTEST";
  note?: string;
  sentAt?: Date;
}): Promise<ResolveOutcome> {
  const now = input.sentAt ?? new Date();

  const event = await prisma.event.findUnique({
    where: { id: input.eventId },
    include: {
      covenant: {
        select: { status: true, subjectId: true, allyId: true, subject: { select: { timeZone: true } } },
      },
    },
  });

  if (!event) return { ok: false, reason: "NOT_FOUND" };
  if (event.covenant.subjectId !== input.subjectId) return { ok: false, reason: "NOT_YOURS" };

  // Once the covenant has ended there is no ally to tell. See `lapseExpiredEvents`.
  if (event.covenant.status !== "ACTIVE") return { ok: false, reason: "COVENANT_ENDED" };

  // The window beat him to it. That is not "already settled": he has to know
  // that what he wrote did not go.
  if (event.state === "LAPSED") return { ok: false, reason: "WINDOW_EXPIRED" };

  const transition = applyAction({
    state: event.state,
    action: input.action,
    windowExpiresAt: event.windowExpiresAt,
    now,
  });

  if (!transition.ok) {
    if (transition.reason === "ALREADY_RESOLVED") return { ok: false, reason: "ALREADY_RESOLVED" };
    if (transition.reason === "WINDOW_EXPIRED") return { ok: false, reason: "WINDOW_EXPIRED" };
    return { ok: false, reason: "ILLEGAL" };
  }

  const note = input.note?.trim().slice(0, DISCLOSURE_NOTE_MAX_LENGTH) || null;

  const outcome = await prisma.$transaction(async (tx) => {
    // Guarded on `state: "PENDING"` so two submissions cannot both resolve it.
    const updated = await tx.event.updateMany({
      where: { id: event.id, state: "PENDING" },
      data: { state: transition.state, resolvedAt: now, disclosureNote: note },
    });
    if (updated.count === 0) return { resolved: false as const };

    const delivery = await recordResolutionForAlly(tx, {
      allyId: event.covenant.allyId,
      eventId: event.id,
      covenantId: event.covenantId,
      state: transition.state,
      category: event.category,
      occurredAt: event.occurredAt,
      lastSeenAt: event.lastSeenAt,
      zone: zoneOf(event.covenant.subject),
      disclosureNote: note,
    });
    return { resolved: true as const, delivery };
  });
  if (!outcome.resolved) {
    const settled = await prisma.event.findUnique({ where: { id: event.id }, select: { state: true } });
    return { ok: false, reason: settled?.state === "LAPSED" ? "WINDOW_EXPIRED" : "ALREADY_RESOLVED" };
  }

  await deliver(outcome.delivery);

  return { ok: true, state: transition.state };
}

/**
 * Lapse every window that has run out. Called by the sweep, and by the sweep's
 * own wait for the next one (`lapseOnTime`).
 *
 * Each event is claimed with a guarded update in the same transaction as the
 * ally's record of it, so two overlapping sweeps cannot report the same lapse
 * twice, and a failure half way cannot mark one as reported when it was not.
 *
 * A window that was still open when the covenant ended is closed here without
 * a word to anyone. Both men were told in writing that no further events would
 * reach the ally once it ended, and that promise outranks the report.
 */
export async function lapseExpiredEvents(now = new Date()): Promise<number> {
  const expired = await prisma.event.findMany({
    where: { state: "PENDING", windowExpiresAt: { lte: new Date(now.getTime() - LAPSE_AFTER_MS) } },
    include: {
      covenant: { select: { status: true, allyId: true, subject: { select: { timeZone: true } } } },
    },
    orderBy: { windowExpiresAt: "asc" },
    take: 200,
  });

  let lapsed = 0;

  for (const event of expired) {
    const transition = applyAction({
      state: event.state,
      action: "LAPSE",
      windowExpiresAt: event.windowExpiresAt,
      now,
    });
    if (!transition.ok) continue;

    const outcome = await prisma.$transaction(async (tx) => {
      const claimed = await tx.event.updateMany({
        where: { id: event.id, state: "PENDING" },
        data: { state: "LAPSED", resolvedAt: now },
      });
      if (claimed.count === 0) return { claimed: false as const };
      if (event.covenant.status !== "ACTIVE") return { claimed: true as const, delivery: null };

      const delivery = await recordResolutionForAlly(tx, {
        allyId: event.covenant.allyId,
        eventId: event.id,
        covenantId: event.covenantId,
        state: "LAPSED",
        category: event.category,
        occurredAt: event.occurredAt,
        lastSeenAt: event.lastSeenAt,
        zone: zoneOf(event.covenant.subject),
      });
      return { claimed: true as const, delivery };
    });
    if (!outcome.claimed) continue;

    if (outcome.delivery) await deliver(outcome.delivery);
    lapsed += 1;
  }

  return lapsed;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Wait for each window that ends before `until`, and lapse it when it does.
 *
 * The sweep comes every ten minutes, so on its own it told an ally up to ten
 * minutes late. No window is shorter than ten minutes, so some sweep always
 * runs while each one is open: that sweep stays for it.
 *
 * Nothing is asked of the database while it waits, and with no window about to
 * end it returns at once. If it is cut short, the next sweep lapses what it
 * left. If two of them wait for the same window, the guarded update in
 * `lapseExpiredEvents` lets one report it.
 */
export async function lapseOnTime(until: Date): Promise<number> {
  let lapsed = 0;
  for (;;) {
    const next = await patiently(() =>
      prisma.event.findFirst({
        where: { state: "PENDING", windowExpiresAt: { lte: until } },
        orderBy: { windowExpiresAt: "asc" },
        select: { windowExpiresAt: true },
      }),
    );
    if (!next) return lapsed;

    await sleep(Math.max(0, lapseDueAt(next.windowExpiresAt).getTime() - Date.now()) + 50);
    lapsed += await patiently(() => lapseExpiredEvents());
  }
}

/**
 * The database goes to sleep while nobody asks it anything, and drops the
 * connection. The first question after a long wait may find that out.
 */
async function patiently<T>(job: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await job();
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(attempt * 1000);
    }
  }
}
