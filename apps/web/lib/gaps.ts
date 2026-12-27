/**
 * Gaps: a phone in use that Ẹ̀rí did not see.
 *
 * Silence (`lib/silence.ts`) is what the server notices when a device says
 * nothing. A gap is what the device says about itself, so it needs no sweep and
 * no six hours: the ally is told as soon as it arrives, and again when it is
 * over. A man who switches it off and on again has not hidden anything. He has
 * told his ally when, and for how long.
 */

import "server-only";

import type { GapReason } from "@eri/protocol";

import { COPY, deliver, recordNotification } from "@/lib/notify";
import { prisma } from "@/lib/prisma";
import { zoneOf } from "@/lib/time";

export type GapReport = {
  deviceId: string;
  gapKey: string;
  reason: GapReason;
  startedAt: Date;
  usedMinutes?: number;
  endedAt?: Date;
};

export async function recordGap(report: GapReport, now = new Date()): Promise<void> {
  // The phone's clock is not to be trusted with the future, nor with an end before its beginning.
  const startedAt = report.startedAt > now ? now : report.startedAt;
  const endedAt = report.endedAt
    ? new Date(Math.min(Math.max(report.endedAt.getTime(), startedAt.getTime()), now.getTime()))
    : null;
  // While it was stopped it counted nothing, and a small number would read as little use.
  const usedMinutes = report.reason === "STOPPED" ? null : (report.usedMinutes ?? null);

  const where = { deviceId_gapKey: { deviceId: report.deviceId, gapKey: report.gapKey } };
  await prisma.gap.upsert({
    where,
    create: { deviceId: report.deviceId, gapKey: report.gapKey, reason: report.reason, startedAt, usedMinutes, endedAt },
    update: { usedMinutes, ...(endedAt ? { endedAt } : {}) },
  });

  const gap = await prisma.gap.findUnique({
    where,
    include: {
      device: {
        select: {
          label: true,
          covenant: { select: { id: true, status: true, allyId: true, subject: { select: { timeZone: true } } } },
        },
      },
    },
  });
  if (!gap) return;
  const covenant = gap.device.covenant;
  if (covenant.status !== "ACTIVE" || !covenant.allyId) return;
  if (gap.allyNotifiedAt && (!gap.endedAt || gap.allyToldOverAt)) return;

  // Claimed and recorded together, so a retry arriving beside the first tells him once.
  const allyId = covenant.allyId;
  const delivery = await prisma.$transaction(async (tx) => {
    const claimed = await tx.gap.updateMany({
      where: { id: gap.id, allyNotifiedAt: gap.allyNotifiedAt, allyToldOverAt: null },
      data: { allyNotifiedAt: gap.allyNotifiedAt ?? now, ...(gap.endedAt ? { allyToldOverAt: now } : {}) },
    });
    if (claimed.count === 0) return null;
    const { subject, body } = COPY.gap(
      { ...gap, toldBefore: gap.allyNotifiedAt !== null },
      gap.device.label,
      now,
      zoneOf(covenant.subject),
    );
    return recordNotification(tx, { userId: allyId, kind: "SILENCE_ALERT", body, covenantId: covenant.id, subject });
  });
  await deliver(delivery);
}
