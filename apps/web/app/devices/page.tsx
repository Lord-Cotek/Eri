import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  DEVICE_PLATFORM_LABELS,
  HEARTBEAT_INTERVAL_MINUTES,
  PLATFORM_CAPABILITIES,
  silenceThresholdsFor,
  type DevicePlatform,
} from "@eri/protocol";

import { PairingCodeButton, RetireDeviceButton } from "@/components/DeviceControls";
import { Shell } from "@/components/Shell";
import { Card, Eyebrow, TONE_TEXT, type Tone } from "@/components/ui";
import { currentUserId } from "@/lib/auth";
import { allyCovenants, displayName, subjectCovenant } from "@/lib/covenant";
import { devicesFor } from "@/lib/queries";
import { gapLine } from "@/lib/gap-lines";
import { dayAndTime, humanDuration, zoneOf } from "@/lib/time";
import { simulatorEnabled } from "@/lib/dev-simulator";

export const metadata: Metadata = { title: "Devices", robots: { index: false } };
export const dynamic = "force-dynamic";

function heartbeatState(
  platform: DevicePlatform,
  lastHeartbeatAt: Date | null,
  registeredAt: Date,
): { label: string; tone: Tone } {
  const thresholds = silenceThresholdsFor(platform);
  const minutes = (Date.now() - (lastHeartbeatAt ?? registeredAt).getTime()) / 60_000;
  if (minutes >= thresholds.alertAfterMinutes) return { label: "Silent", tone: "alert" };
  if (minutes >= thresholds.warningAfterMinutes) return { label: "Late", tone: "amber" };
  return { label: "Reporting", tone: "steel" };
}

const alertAfterHours = (platform: DevicePlatform) => silenceThresholdsFor(platform).alertAfterMinutes / 60;

export default async function DevicesPage() {
  const userId = await currentUserId();
  if (!userId) redirect("/signin?callbackUrl=/devices");

  const covenant = await subjectCovenant(userId);
  const devices = await devicesFor(userId);
  // An ally has nothing to install, and would otherwise be told to wait for an ally of his own.
  const isAlly = !covenant && (await allyCovenants(userId)).some((theirs) => theirs.status === "ACTIVE");
  const zone = zoneOf(covenant?.subject);
  const allyName = covenant?.ally ? displayName(covenant.ally) : "your ally";

  return (
    <Shell active="/devices" showSimulator={simulatorEnabled()}>
      <div className="rise space-y-12">
        <section className="max-w-prose">
          <Eyebrow>Devices</Eyebrow>
          <h1 className="mt-5 font-serif text-3xl">Your devices, checking in.</h1>
          <p className="mt-4 text-sm text-muted">
            Each device reports every {HEARTBEAT_INTERVAL_MINUTES} minutes. When one falls behind it is
            marked late, which stays between you and this page; when it falls further behind it is silent,
            and your ally is told. The thresholds differ by platform — iPhone is given longer, because iOS
            schedules background work itself and a strict window would cry wolf.
          </p>
          <p className="mt-4 text-sm text-muted">
            Ẹ̀rí cannot stop you uninstalling a sentinel and does not pretend to. It can only report that a
            device went quiet, or that it is there and cannot look.
          </p>
        </section>

        <section>
          {devices.length === 0 ? (
            <Card className="p-8">
              <p className="text-sm text-muted">
                {covenant?.status === "ACTIVE"
                  ? "No devices yet. The Android app is being tested and is not in Google Play, so it is installed by hand. When it is on your phone, make a code below and type it in there. The iPhone app is still being built."
                  : isAlly
                    ? "You are an ally, so there is nothing to install or register here. This page is for the phone of a man who has a covenant of his own."
                    : covenant
                      ? "Devices can be registered once your ally has signed."
                      : "You have no covenant yet. Devices can be registered once you have one and your ally has signed."}
              </p>
            </Card>
          ) : (
            <ul className="divide-y divide-border border border-border">
              {devices.map((device) => {
                const heartbeat = heartbeatState(device.platform, device.lastHeartbeatAt, device.registeredAt);
                const blind = device.notWatchingSince !== null && heartbeat.label === "Reporting";
                const gap = heartbeat.label === "Reporting" ? device.gaps[0] : undefined;
                const state =
                  gap?.reason === "OFF"
                    ? { label: "Switched off", tone: "alert" as const }
                    : blind || gap
                      ? { label: "Cannot see", tone: "amber" as const }
                      : heartbeat;
                const capability = PLATFORM_CAPABILITIES[device.platform];
                const since = Date.now() - (device.lastHeartbeatAt ?? device.registeredAt).getTime();
                return (
                  <li key={device.id} className="px-6 py-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <span className="text-ink">{device.label}</span>
                      <span className={`text-xs uppercase tracking-[0.15em] ${TONE_TEXT[state.tone]}`}>
                        {state.label}
                      </span>
                    </div>

                    <p className="mt-2 text-xs text-muted">
                      {DEVICE_PLATFORM_LABELS[device.platform]} · sentinel {device.sentinelVersion} ·
                      classifier {device.classifierVersion}
                    </p>

                    {capability.caveat && (
                      <p className="mt-3 border-l-2 border-steel/40 pl-4 text-xs text-muted">
                        {capability.caveat}
                      </p>
                    )}

                    <p className="mt-2 text-xs text-muted">
                      {device.lastHeartbeatAt
                        ? `Last reported ${humanDuration(since)} ago, at ${dayAndTime(device.lastHeartbeatAt, zone)}.`
                        : `Registered ${dayAndTime(device.registeredAt, zone)}. It has never reported.`}
                    </p>

                    {blind && device.notWatchingSince && (
                      <p className="mt-3 border-l-2 border-amber/40 pl-4 text-xs text-amber">
                        It has not been able to look since {dayAndTime(device.notWatchingSince, zone)}. Open Ẹ̀rí on
                        this phone and let it look again. After {alertAfterHours(device.platform)} hours, {allyName} is told.
                      </p>
                    )}

                    {device.gaps.map((open) => (
                      <p key={open.id} className="mt-3 border-l-2 border-amber/40 pl-4 text-xs text-amber">
                        {gapLine(open, device.label, zone)} {allyName} has been told.
                      </p>
                    ))}

                    {device.silences
                      .filter((silence) => silence.kind === "QUIET")
                      .slice(0, 1)
                      .map((silence) => (
                        <p key={silence.id} className="mt-3 border-l-2 border-alert/40 pl-4 text-xs text-alert">
                          Silent since {dayAndTime(silence.startedAt, zone)} ({silence.severity.toLowerCase()}).
                        </p>
                      ))}

                    <div className="mt-4">
                      <RetireDeviceButton deviceId={device.id} allyName={allyName} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {covenant?.status === "ACTIVE" && (
          <section className="border-t border-border pt-10">
            <Eyebrow>Register a device</Eyebrow>
            <p className="mt-3 max-w-prose text-sm text-muted">
              The code is shown once, here, and is good for fifteen minutes. It is never emailed — a pairing
              code in an inbox is a pairing code in somebody else&apos;s hands.
            </p>
            <div className="mt-6">
              <PairingCodeButton simulator={simulatorEnabled()} />
            </div>
          </section>
        )}
      </div>
    </Shell>
  );
}
