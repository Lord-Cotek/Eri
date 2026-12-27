/**
 * Silence detection.
 *
 * You cannot make an app un-uninstallable. Ẹ̀rí does not try. It makes the
 * absence reportable instead, and that is the honest version of the promise
 * every product in this category quietly breaks.
 *
 * Two thresholds: 60 minutes is a WARNING and stays between the man and his own
 * devices page; 6 hours is an ALERT and the ally is told. The gap between them
 * is deliberate — a flat battery should not summon anybody.
 *
 * The same two thresholds apply to a device that checks in on time and says it
 * has not been able to look. Android asks a man to allow screen capture again
 * after a restart or a lock, and a phone where he never did would otherwise
 * look exactly like a good week.
 */

import "server-only";

import { silenceThresholdsFor } from "@eri/protocol";

import { COPY, deliver, recordNotification } from "@/lib/notify";
import { prisma } from "@/lib/prisma";

export type SilenceSweepResult = { opened: number; escalated: number; allyNotified: number };

export async function sweepSilences(now = new Date()): Promise<SilenceSweepResult> {
  const devices = await prisma.device.findMany({
    where: { status: { not: "RETIRED" } },
    select: {
      id: true,
      label: true,
      platform: true,
      subjectId: true,
      covenantId: true,
      lastHeartbeatAt: true,
      registeredAt: true,
      notWatchingSince: true,
      silences: { where: { endedAt: null }, orderBy: { startedAt: "desc" } },
    },
  });

  const result: SilenceSweepResult = { opened: 0, escalated: 0, allyNotified: 0 };

  for (const device of devices) {
    // Thresholds are per-platform. iOS cannot hold a 15-minute cadence — its
    // background refresh is scheduled by the system — so holding an iPhone to
    // Android's window would cry wolf on a device behaving exactly as Apple
    // intends, and an ally who learns to ignore silence alerts ignores the one
    // that matters. See packages/protocol/src/categories.ts.
    const thresholds = silenceThresholdsFor(device.platform);
    const warningCutoff = new Date(now.getTime() - thresholds.warningAfterMinutes * 60_000);
    const alertCutoff = new Date(now.getTime() - thresholds.alertAfterMinutes * 60_000);

    // A device that has never spoken is timed from registration, so a sentinel
    // that was installed and never ran is not invisible.
    const lastSeen = device.lastHeartbeatAt ?? device.registeredAt;
    // Not checking in says more than not looking, so it is what gets reported.
    const kind = lastSeen <= warningCutoff ? ("QUIET" as const) : ("NOT_WATCHING" as const);
    const since = kind === "QUIET" ? lastSeen : device.notWatchingSince;
    if (!since || since > warningCutoff) continue;

    const severity = since <= alertCutoff ? "ALERT" : "WARNING";
    const open = device.silences.find((silence) => silence.kind === kind);

    if (!open) {
      await prisma.silence.create({ data: { deviceId: device.id, startedAt: since, kind, severity } });
      if (kind === "QUIET") await prisma.device.update({ where: { id: device.id }, data: { status: "SILENT" } });
      result.opened += 1;
    } else if (open.severity === "WARNING" && severity === "ALERT") {
      await prisma.silence.update({ where: { id: open.id }, data: { severity: "ALERT" } });
      result.escalated += 1;
    }

    if (severity !== "ALERT") continue;

    // Re-read so an escalation in this same pass is included.
    const silence = await prisma.silence.findFirst({
      where: { deviceId: device.id, endedAt: null, severity: "ALERT", kind },
      orderBy: { startedAt: "desc" },
    });
    if (!silence || silence.allyNotifiedAt) continue;

    // The covenant this device was bound to at registration, by id. A device
    // belonging to an ended covenant must not raise an alert to the ally of a
    // newer one.
    const covenant = await prisma.covenant.findUnique({
      where: { id: device.covenantId },
      select: { id: true, allyId: true, status: true },
    });
    if (covenant?.status !== "ACTIVE" || !covenant.allyId) continue;

    // Claim and record together, so two overlapping sweeps cannot double-alert
    // and a failure cannot leave an alert marked as sent that never was.
    const allyId = covenant.allyId;
    const outcome = await prisma.$transaction(async (tx) => {
      const claimed = await tx.silence.updateMany({
        where: { id: silence.id, allyNotifiedAt: null },
        data: { allyNotifiedAt: now },
      });
      if (claimed.count === 0) return { claimed: false as const };
      const delivery = await recordNotification(tx, {
        userId: allyId,
        kind: "SILENCE_ALERT",
        body: (kind === "QUIET" ? COPY.silenceAlert : COPY.notWatchingAlert)(
          device.label,
          now.getTime() - since.getTime(),
        ),
        covenantId: covenant.id,
        subject: kind === "QUIET" ? "Ẹ̀rí — a device has gone quiet" : "Ẹ̀rí — a device cannot see",
      });
      return { claimed: true as const, delivery };
    });
    if (!outcome.claimed) continue;

    await deliver(outcome.delivery);
    result.allyNotified += 1;
  }

  return result;
}
