/**
 * Weekly digests.
 *
 * The digest is the ally's rhythm. Its top line is one question to ask him this
 * week, because a list of events is a report and allies stop reading reports.
 *
 * Ẹlẹ́rìí writes the question from counts and timings. The summary beneath it is
 * written without a model, from the same counts — facts do not need a language
 * model and should not wait on one.
 */

import "server-only";

import { Prisma, type Digest } from "@prisma/client";

import { plainWeekSummary, weeklyQuestion } from "@/lib/elerii";
import { COPY, deliver, recordNotification } from "@/lib/notify";
import { prisma } from "@/lib/prisma";
import { weekHasOpenWindow, weekRhythm } from "@/lib/queries";
import { addDays, weekBounds, weekStart, zoneOf, type CalendarDay } from "@/lib/time";

/**
 * Generate the digest for a covenant's week, if it does not exist yet.
 *
 * Keyed on `(covenantId, weekStart)` with a unique constraint, so two
 * overlapping sweeps produce one digest rather than two.
 */
export async function generateDigest(input: {
  covenantId: string;
  activatedAt: Date | null;
  allyId: string | null;
  week: CalendarDay;
  zone: string;
}): Promise<Digest | null> {
  // No digest for a week the covenant did not exist in. "No events this week"
  // would be true, and it would read as an account of a week nobody was
  // recording.
  if (!input.activatedAt || input.activatedAt >= weekBounds(input.week, input.zone).end) return null;

  const existing = await prisma.digest.findUnique({
    where: { covenantId_weekStart: { covenantId: input.covenantId, weekStart: input.week } },
  });
  if (existing) return null;

  // Refuse to write a digest while any window in that week is still open.
  //
  // `weekRhythm` counts resolved events only, so a digest written now would be
  // accurate about what it counted and wrong about the week — and it would
  // reach the ally while the subject still had his chance to speak. Waiting
  // costs nothing: the sweep runs every ten minutes and will pick this week up
  // as soon as the last window closes.
  if (await weekHasOpenWindow(input.covenantId, input.week, input.zone)) return null;

  const rhythm = await weekRhythm({ id: input.covenantId, activatedAt: input.activatedAt }, input.week, input.zone);
  const question = await weeklyQuestion(rhythm);

  try {
    const { digest, delivery } = await prisma.$transaction(async (tx) => {
      const digest = await tx.digest.create({
        data: {
          covenantId: input.covenantId,
          weekStart: input.week,
          questionText: question.text,
          summaryText: plainWeekSummary(rhythm),
        },
      });
      const delivery = input.allyId
        ? await recordNotification(tx, {
            userId: input.allyId,
            kind: "DIGEST_READY",
            body: COPY.digestReady(),
            covenantId: input.covenantId,
            digestId: digest.id,
            subject: "Ẹ̀rí — this week",
          })
        : null;
      return { digest, delivery };
    });

    if (delivery) await deliver(delivery);
    return digest;
  } catch (error) {
    // Lost the race with a concurrent sweep. One digest is the correct outcome.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }
}

/**
 * Generate last week's digest for every active covenant.
 *
 * "Last week" rather than "this week": a digest for a week still in progress
 * would be a partial account, and the ally would read it as the whole one.
 */
export async function generateDueDigests(now = new Date()): Promise<number> {
  const covenants = await prisma.covenant.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, activatedAt: true, allyId: true, subject: { select: { timeZone: true } } },
  });

  let generated = 0;
  for (const covenant of covenants) {
    // Whose week? His. It turns over at midnight where he is.
    const zone = zoneOf(covenant.subject);
    const digest = await generateDigest({
      covenantId: covenant.id,
      activatedAt: covenant.activatedAt,
      allyId: covenant.allyId,
      week: addDays(weekStart(now, zone), -7),
      zone,
    });
    if (digest) generated += 1;
  }
  return generated;
}
