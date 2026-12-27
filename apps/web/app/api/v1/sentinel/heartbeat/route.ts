/**
 * POST /api/v1/sentinel/heartbeat
 *
 * Every 15 minutes. The most important endpoint in the system.
 *
 * Ẹ̀rí cannot stop a man deleting the app, so it does not pretend to. What it
 * can do is notice when a device stops speaking, and say so. Silence is the
 * loudest signal here, and this is where it is measured from.
 *
 * A heartbeat is accepted even when the covenant has ended, so the sentinel
 * learns that it should stop and uninstall itself rather than retrying forever.
 */

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { HEARTBEAT_INTERVAL_MINUTES, heartbeatRequest } from "@eri/protocol";

import { recordGap } from "@/lib/gaps";
import { prisma } from "@/lib/prisma";
import { LIMITS } from "@/lib/rate-limit";
import { authenticateDevice, readEnvelope, sentinelRoute } from "@/lib/sentinel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = sentinelRoute(async (request: NextRequest) => {
  const read = await readEnvelope(request, heartbeatRequest);
  if (!read.ok) return read.response;

  const { envelope, signature, raw } = read.value;

  const auth = await authenticateDevice({
    deviceId: envelope.deviceId,
    nonce: envelope.nonce,
    signature,
    raw,
    limit: LIMITS.heartbeat,
    allowInactiveCovenant: true,
  });
  if (!auth.ok) return auth.response;

  // The covenant has ended, and this device was retired with it. It is told, and
  // nothing is written: a last heartbeat must not bring it back.
  if (!auth.device.covenantActive) {
    return NextResponse.json({
      ok: true,
      graceWindowMinutes: auth.device.graceWindowMinutes,
      heartbeatIntervalMinutes: HEARTBEAT_INTERVAL_MINUTES,
      covenantActive: false,
      openEvents: [],
    });
  }

  const now = new Date();

  await prisma.$transaction(async (tx) => {
    // The first "I cannot look" starts the clock; later ones leave it running.
    // A phone that reports its gaps says far more, and sooner, so it has no clock here.
    if (envelope.watching === false && !envelope.gapKey) {
      await tx.device.updateMany({
        where: { id: auth.device.id, notWatchingSince: null },
        data: { notWatchingSince: now },
      });
    }

    await tx.device.update({
      where: { id: auth.device.id },
      data: {
        lastHeartbeatAt: now,
        status: "ACTIVE",
        sentinelVersion: envelope.sentinelVersion,
        classifierVersion: envelope.classifierVersion,
        ...(envelope.watching === true || envelope.gapKey ? { notWatchingSince: null } : {}),
        ...(envelope.osVersion ? { osVersion: envelope.osVersion } : {}),
      },
    });

    // A device that has come back closes its own silence. The record of the
    // gap stays — it happened, and the ally was told about it. One that is back
    // but still cannot look has ended the quiet, and not the other thing.
    await tx.silence.updateMany({
      where: {
        deviceId: auth.device.id,
        endedAt: null,
        ...(envelope.watching === false && !envelope.gapKey ? { kind: "QUIET" as const } : {}),
      },
      data: { endedAt: now },
    });
  });

  if (envelope.gapKey && envelope.gapReason && envelope.gapStartedAt) {
    await recordGap({
      deviceId: auth.device.id,
      gapKey: envelope.gapKey,
      reason: envelope.gapReason,
      startedAt: new Date(envelope.gapStartedAt),
      usedMinutes: envelope.gapUsedMinutes,
      endedAt: envelope.gapEndedAt ? new Date(envelope.gapEndedAt) : undefined,
    });
  }

  // Only this device's own, and only back to the man they are waiting for.
  const open = await prisma.event.findMany({
    where: { deviceId: auth.device.id, state: "PENDING", windowExpiresAt: { gt: now } },
    select: { id: true },
    take: 50,
  });

  return NextResponse.json({
    ok: true,
    graceWindowMinutes: auth.device.graceWindowMinutes,
    heartbeatIntervalMinutes: HEARTBEAT_INTERVAL_MINUTES,
    covenantActive: true,
    openEvents: open.map((event) => event.id),
  });
});
