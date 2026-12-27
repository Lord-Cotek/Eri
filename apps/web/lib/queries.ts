/**
 * Reads for the surfaces.
 *
 * The important one is `allyTimeline`. It filters on resolved states in the
 * query itself rather than fetching everything and filtering in the component,
 * so a pending event is never loaded into a page the ally can see — not into
 * the props, not into the HTML, not into a React payload he could open the
 * devtools on.
 */

import "server-only";

import type { AntecedentKind, EventCategory, EventState, GapReason, SilenceKind } from "@prisma/client";
import { PLATFORM_CAPABILITIES, RESOLVED_STATES } from "@eri/protocol";

import { prisma } from "@/lib/prisma";
import { addDays, calendarDay, dayKey, dayStart, hourOf, weekBounds, type CalendarDay } from "@/lib/time";
import type { WeekRhythm } from "@/lib/elerii";

/* ------------------------------------------------------------------ */
/* The subject's surface                                               */
/* ------------------------------------------------------------------ */

/**
 * Every open event, the one that runs out first on top. Only ever visible to
 * the subject.
 *
 * All of them, not the latest: a man shown one window while an earlier one ran
 * out behind it would be reported for not answering a question he was never
 * shown.
 */
export async function pendingEvents(covenantId: string) {
  return prisma.event.findMany({
    where: { covenantId, state: "PENDING" },
    orderBy: { windowExpiresAt: "asc" },
    select: { id: true, category: true, occurredAt: true, lastSeenAt: true, windowExpiresAt: true },
  });
}

/**
 * The event he just settled, if he settled one a moment ago.
 *
 * Once an event resolves it stops being pending, so the card he was looking at
 * disappears from his page. Without this he would be left staring at a screen
 * with no sign that anything happened — and the one thing he needs to know is
 * that his ally was told he came forward. Derived from the server so it
 * survives a reload.
 */
export async function justResolvedEvent(covenantId: string, withinMinutes = 15) {
  const since = new Date(Date.now() - withinMinutes * 60_000);
  return prisma.event.findFirst({
    where: { covenantId, resolvedAt: { gte: since } },
    orderBy: { resolvedAt: "desc" },
    select: { id: true, state: true, category: true, occurredAt: true, resolvedAt: true, disclosureNote: true },
  });
}

export type RhythmPoint = {
  day: string;
  label: string;
  events: number;
  disclosed: number;
  lapsed: number;
};

/**
 * Disclosure honesty over time.
 *
 * Note what this does not compute: a "clean" count. The headline is days of
 * honest disclosure, and a day with three owned events is a better day than a
 * day with one lapsed one.
 */
export async function disclosureRhythm(covenantId: string, zone: string, days = 30): Promise<RhythmPoint[]> {
  const first = addDays(calendarDay(new Date(), zone), -(days - 1));

  const events = await prisma.event.findMany({
    where: { covenantId, occurredAt: { gte: dayStart(first, zone) } },
    select: { occurredAt: true, state: true },
    orderBy: { occurredAt: "asc" },
  });

  const buckets = new Map<string, RhythmPoint>();
  for (let i = 0; i < days; i++) {
    const date = addDays(first, i);
    const key = dayKey(date);
    buckets.set(key, {
      day: key,
      label: `${date.getUTCDate()}/${date.getUTCMonth() + 1}`,
      events: 0,
      disclosed: 0,
      lapsed: 0,
    });
  }

  for (const event of events) {
    const bucket = buckets.get(dayKey(calendarDay(event.occurredAt, zone)));
    if (!bucket) continue;
    bucket.events += 1;
    if (event.state === "DISCLOSED") bucket.disclosed += 1;
    if (event.state === "LAPSED") bucket.lapsed += 1;
  }

  return [...buckets.values()];
}

/**
 * Consecutive days on which nothing was left unowned.
 *
 * A day with no events counts — silence is not dishonesty. A day with a lapsed
 * window breaks it. Counted from the day the covenant became active and no
 * further back: a man who signed this morning has one day, not a hundred and
 * eighty. This is a *disclosure* streak, and it is never rendered as a flame, a
 * badge, or a number to protect.
 */
export async function disclosureStreakDays(
  covenant: { id: string; activatedAt: Date | null },
  zone: string,
  now = new Date(),
): Promise<number> {
  if (!covenant.activatedAt) return 0;

  const today = calendarDay(now, zone);
  const lastLapse = await prisma.event.findFirst({
    where: { covenantId: covenant.id, state: "LAPSED", occurredAt: { lte: now } },
    orderBy: { occurredAt: "desc" },
    select: { occurredAt: true },
  });

  const began = calendarDay(covenant.activatedAt, zone);
  const broke = lastLapse ? addDays(calendarDay(lastLapse.occurredAt, zone), 1) : began;
  const from = Math.max(began.getTime(), broke.getTime());
  return Math.max(0, Math.round((today.getTime() - from) / 86_400_000) + 1);
}

/** Recent antecedent signals for this man's devices. His alone. */
export async function recentAntecedents(subjectId: string, hours = 48) {
  const since = new Date(Date.now() - hours * 3_600_000);
  return prisma.antecedent.findMany({
    where: { device: { subjectId }, occurredAt: { gte: since } },
    orderBy: { occurredAt: "desc" },
    select: { id: true, kind: true, occurredAt: true },
    take: 50,
  });
}

export async function antecedentSummary(subjectId: string, zone: string, days = 14) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.antecedent.findMany({
    where: { device: { subjectId }, occurredAt: { gte: since } },
    select: { kind: true, occurredAt: true },
  });

  const counts: Partial<Record<AntecedentKind, number>> = {};
  const hourCounts = new Map<number, number>();
  for (const row of rows) {
    counts[row.kind] = (counts[row.kind] ?? 0) + 1;
    const hour = hourOf(row.occurredAt, zone);
    hourCounts.set(hour, (hourCounts.get(hour) ?? 0) + 1);
  }

  const hours = [...hourCounts.entries()]
    .sort(([, a], [, b]) => b - a)
    .slice(0, 3)
    .map(([hour]) => hour);

  return { counts, hours, days };
}

/* ------------------------------------------------------------------ */
/* The ally's surface                                                  */
/* ------------------------------------------------------------------ */

export type TimelineEntry = {
  id: string;
  category: EventCategory;
  occurredAt: Date;
  lastSeenAt: Date | null;
  resolvedAt: Date | null;
  state: Exclude<EventState, "PENDING">;
  disclosureNote: string | null;
  acknowledged: boolean;
};

/**
 * The ally's timeline. Resolved events only, enforced in the query.
 *
 * There is no code path anywhere that hands an ally a PENDING event. This is
 * the one that would be tempting to loosen; do not.
 */
export async function allyTimeline(covenantId: string, allyId: string, take = 40): Promise<TimelineEntry[]> {
  const events = await prisma.event.findMany({
    where: { covenantId, state: { in: [...RESOLVED_STATES] } },
    orderBy: { occurredAt: "desc" },
    take,
    select: {
      id: true,
      category: true,
      occurredAt: true,
      lastSeenAt: true,
      resolvedAt: true,
      state: true,
      disclosureNote: true,
      allyAcks: { where: { allyId }, select: { id: true }, take: 1 },
    },
  });

  return events.map((event) => ({
    id: event.id,
    category: event.category,
    occurredAt: event.occurredAt,
    lastSeenAt: event.lastSeenAt,
    resolvedAt: event.resolvedAt,
    state: event.state as Exclude<EventState, "PENDING">,
    disclosureNote: event.disclosureNote,
    acknowledged: event.allyAcks.length > 0,
  }));
}

/**
 * Which platforms the subject's devices run on, and whether any of them only
 * sees part of the picture.
 *
 * The ally is shown this because it changes what a quiet timeline *means*. On
 * iPhone, Ẹ̀rí reports attempts it blocked — nothing else is visible to any app
 * — so an empty week is not evidence of a good week. Letting him infer
 * otherwise would be the most damaging thing this product could do quietly.
 */
export async function coverageFor(covenantId: string) {
  const devices = await prisma.device.findMany({
    where: { covenantId, status: { not: "RETIRED" } },
    select: { platform: true },
    distinct: ["platform"],
  });

  const platforms = devices.map((device) => device.platform);
  const caveats = [
    ...new Set(
      platforms
        .map((platform) => PLATFORM_CAPABILITIES[platform].caveat)
        .filter((caveat): caveat is string => Boolean(caveat)),
    ),
  ];

  return { platforms, caveats, hasDevices: platforms.length > 0 };
}

export async function latestDigest(covenantId: string, allyId: string) {
  const digest = await prisma.digest.findFirst({
    where: { covenantId },
    orderBy: { weekStart: "desc" },
    include: { allyAcks: { where: { allyId }, select: { id: true }, take: 1 } },
  });
  // He is told that he answered. Without this the button came back on every
  // visit, as though it had not been pressed.
  return digest && { ...digest, acknowledged: digest.allyAcks.length > 0 };
}

/* ------------------------------------------------------------------ */
/* Devices and silence                                                 */
/* ------------------------------------------------------------------ */

export async function devicesFor(subjectId: string) {
  return prisma.device.findMany({
    where: { subjectId, status: { not: "RETIRED" } },
    orderBy: { registeredAt: "asc" },
    select: {
      id: true,
      label: true,
      platform: true,
      status: true,
      lastHeartbeatAt: true,
      registeredAt: true,
      sentinelVersion: true,
      classifierVersion: true,
      notWatchingSince: true,
      silences: {
        where: { endedAt: null },
        orderBy: { startedAt: "desc" },
        select: { id: true, kind: true, severity: true, startedAt: true },
      },
      gaps: {
        where: { endedAt: null },
        orderBy: { startedAt: "desc" },
        select: { id: true, reason: true, startedAt: true, endedAt: true, usedMinutes: true },
      },
    },
  });
}

/**
 * Open silences in one covenant — what the ally is told about.
 *
 * By covenant, not by man, so a gap from before this ally's time is never put
 * in front of him; and never for a retired device, which nobody is waiting on.
 */
export async function openSilences(covenantId: string) {
  return prisma.silence.findMany({
    where: { device: { covenantId, status: { not: "RETIRED" } }, endedAt: null },
    orderBy: { startedAt: "desc" },
    select: {
      id: true,
      kind: true,
      severity: true,
      startedAt: true,
      allyNotifiedAt: true,
      device: { select: { label: true } },
    },
  });
}

/**
 * Time his phone was in use and was not seen, that the ally has been told of:
 * whatever is still going on, and what ended in the last seven days.
 */
export async function recentGaps(covenantId: string, now = new Date()) {
  return prisma.gap.findMany({
    where: {
      device: { covenantId, status: { not: "RETIRED" } },
      allyNotifiedAt: { not: null },
      OR: [{ endedAt: null }, { endedAt: { gt: new Date(now.getTime() - 7 * 86_400_000) } }],
    },
    orderBy: { startedAt: "desc" },
    take: 20,
    select: {
      id: true,
      reason: true,
      startedAt: true,
      endedAt: true,
      usedMinutes: true,
      device: { select: { label: true } },
    },
  });
}

/* ------------------------------------------------------------------ */
/* The week, as Ẹlẹ́rìí is given it                                     */
/* ------------------------------------------------------------------ */

/**
 * Build a week's rhythm.
 *
 * Everything in the returned object is a count, a timestamp or an hour number.
 * That is deliberate: this is the *entire* input Ẹlẹ́rìí is ever given, so the
 * type is the privacy fence.
 */
export async function weekRhythm(
  covenant: { id: string; activatedAt: Date | null },
  week: CalendarDay,
  zone: string,
): Promise<WeekRhythm> {
  const covenantId = covenant.id;
  const { start, end } = weekBounds(week, zone);

  // Resolved events only, filtered in the query.
  //
  // A digest is written for the ally, so it must not be built from anything the
  // ally may not see. A PENDING event counted here would surface in the ally's
  // digest — "2 events, he came forward on 1" — while the second window was
  // still open and the subject still had his chance to speak. That is the one
  // thing the grace window exists to prevent. See docs/PRIVACY-INVARIANTS.md § 4.
  const events = await prisma.event.findMany({
    where: { covenantId, occurredAt: { gte: start, lt: end }, state: { in: [...RESOLVED_STATES] } },
    select: { occurredAt: true, state: true },
  });

  const silences = await prisma.silence.findMany({
    // Any gap that overlaps the week, including one that began before it.
    where: { device: { covenantId }, startedAt: { lt: end }, OR: [{ endedAt: null }, { endedAt: { gt: start } }] },
    select: { kind: true, startedAt: true, endedAt: true },
  });

  // The phone's own count of use, so a night with it off is not a night of use.
  const gaps = await prisma.gap.groupBy({
    by: ["reason"],
    where: { device: { covenantId }, startedAt: { gte: start, lt: end } },
    _sum: { usedMinutes: true },
    _count: true,
  });
  const gapOf = (reason: GapReason) => gaps.find((gap) => gap.reason === reason);

  // Only the part of each gap that fell inside the week. A phone lost on Sunday
  // night was not silent for three days of a week that had an hour left.
  const hoursOf = (kind: SilenceKind) => {
    const ms = silences
      .filter((silence) => silence.kind === kind)
      .reduce((total, silence) => {
        const from = Math.max(silence.startedAt.getTime(), start.getTime());
        const until = Math.min((silence.endedAt ?? new Date()).getTime(), end.getTime());
        return total + Math.max(0, until - from);
      }, 0);
    return Math.round(ms / 3_600_000);
  };

  const hoursOn = (list: typeof events) => [...new Set(list.map((e) => hourOf(e.occurredAt, zone)))].sort((a, b) => a - b);
  const hours = hoursOn(events);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
    .map((day) => ({ day, hours: hoursOn(events.filter((e) => calendarDay(e.occurredAt, zone).getTime() === day.getTime())) }))
    .filter(({ hours }) => hours.length > 0);

  return {
    totalEvents: events.length,
    disclosedByHim: events.filter((e) => e.state === "DISCLOSED").length,
    lapsed: events.filter((e) => e.state === "LAPSED").length,
    contested: events.filter((e) => e.state === "CONTESTED").length,
    hours,
    days,
    disclosureStreakDays: await disclosureStreakDays(covenant, zone, new Date(Math.min(Date.now(), end.getTime() - 1))),
    silenceHours: hoursOf("QUIET"),
    unseenHours: hoursOf("NOT_WATCHING"),
    offMinutes: gapOf("OFF")?._sum.usedMinutes ?? 0,
    hiddenMinutes: gapOf("HIDDEN")?._sum.usedMinutes ?? 0,
    timesStopped: gapOf("STOPPED")?._count ?? 0,
  };
}

/**
 * Is any event in this week still inside its grace window?
 *
 * `weekRhythm` excludes pending events, so a digest generated now would be
 * accurate about what it counted and wrong about the week. Generating it later
 * costs nothing; generating it early spends a man's window for him.
 */
export async function weekHasOpenWindow(covenantId: string, week: CalendarDay, zone: string): Promise<boolean> {
  const { start, end } = weekBounds(week, zone);
  const open = await prisma.event.count({
    where: { covenantId, occurredAt: { gte: start, lt: end }, state: "PENDING" },
  });
  return open > 0;
}
