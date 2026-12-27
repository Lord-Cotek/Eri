import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { GraceWindowForm, NameForm, RevokeForm } from "@/components/SettingsForms";
import { Shell } from "@/components/Shell";
import { SignOutButton } from "@/components/SignInForm";
import { Eyebrow, Notice } from "@/components/ui";
import { currentUserId } from "@/lib/auth";
import { allyCovenants, displayName, endedCovenant, subjectCovenant } from "@/lib/covenant";
import { crisisResources } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { longDate, zoneOf } from "@/lib/time";
import { simulatorEnabled } from "@/lib/dev-simulator";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const userId = await currentUserId();
  if (!userId) redirect("/signin?callbackUrl=/settings");

  const [me, asSubject, alliances, ended] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, timeZone: true } }),
    subjectCovenant(userId),
    allyCovenants(userId),
    endedCovenant(userId),
  ]);
  const crisis = crisisResources();
  const zone = zoneOf(me);
  const asAlly = alliances.filter((covenant) => covenant.status === "ACTIVE");

  return (
    <Shell active="/settings" showSimulator={simulatorEnabled()}>
      <div className="rise space-y-14">
        <section className="max-w-prose">
          <Eyebrow>Settings</Eyebrow>
          <h1 className="mt-5 font-serif text-3xl">Your covenant.</h1>
          <div className="mt-8">
            <NameForm current={me?.name ?? null} />
          </div>
        </section>

        {asSubject?.status === "ACTIVE" && (
          <>
            <section className="border-t border-border pt-10">
              <Eyebrow>Grace window</Eyebrow>
              <div className="mt-5">
                <GraceWindowForm
                  current={asSubject.graceWindowMinutes}
                  allyName={displayName(asSubject.ally)}
                />
              </div>
            </section>

            <section className="border-t border-border pt-10">
              <Eyebrow>Ending it</Eyebrow>
              <p className="mt-4 max-w-prose text-sm text-muted">
                You signed version {asSubject.termsVersion} of the terms
                {asSubject.subjectSignedAt ? ` on ${longDate(asSubject.subjectSignedAt, zone)}` : ""}. You may end
                this at any time.
              </p>
              <div className="mt-6">
                <RevokeForm covenantId={asSubject.id} allyName={displayName(asSubject.ally)} as="subject" />
              </div>
            </section>
          </>
        )}

        {asSubject?.status === "PENDING" && (
          <section>
            <Notice tone="steel">
              Your ally has not signed yet. The rest of the settings become available once he has.
            </Notice>
          </section>
        )}

        {asAlly.map((covenant) => (
          <section key={covenant.id} className="border-t border-border pt-10">
            <Eyebrow>You are an ally</Eyebrow>
            <p className="mt-4 max-w-prose text-sm text-muted">
              You stand with {displayName(covenant.subject)} and may step down at any time. He will be told immediately
              when you do.
            </p>
            <div className="mt-6">
              <RevokeForm covenantId={covenant.id} allyName={displayName(covenant.subject)} as="ally" />
            </div>
          </section>
        ))}

        {ended && (
          <section className="border-t border-border pt-10">
            <Eyebrow>Ended</Eyebrow>
            <h2 className="mt-5 font-serif text-2xl">
              {ended.revokedBy === "SUBJECT" && ended.subjectId === userId
                ? `${displayName(ended.ally)} was told immediately.`
                : ended.revokedBy === "ALLY" && ended.allyId === userId
                  ? `${displayName(ended.subject)} was told immediately.`
                  : "This covenant has ended."}
            </h2>
            <p className="mt-4 max-w-prose text-sm text-muted">
              {ended.revokedAt ? `Ended on ${longDate(ended.revokedAt, zone)}. ` : ""}
              It is permanently marked as ended by{" "}
              {ended.revokedBy === "SUBJECT" ? "the subject" : "the ally"}. Nothing already recorded has been
              deleted — events are never deleted.
            </p>
            {ended.subjectId === userId && (
              <p className="mt-4 max-w-prose text-sm text-muted">
                You may start a new covenant whenever you want to. Starting one does not undo this.
              </p>
            )}
          </section>
        )}

        {!asSubject && asAlly.length === 0 && !ended && (
          <section>
            <Notice tone="steel">You are not in a covenant. There is nothing here to configure yet.</Notice>
          </section>
        )}

        <section className="border-t border-border pt-10">
          <Eyebrow>If you are in trouble tonight</Eyebrow>
          <p className="mt-4 max-w-prose text-sm text-muted">
            Ẹ̀rí is not therapy, not treatment, and not pastoral care. If you are in crisis, this is the wrong
            tool. Tell your ally now — not in a window, now — and call your pastor.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink">
            {crisis.name}: {crisis.contact}
            {crisis.hours ? ` — ${crisis.hours}` : ""}
          </p>
          <p className="mt-2 max-w-prose text-sm text-ink">
            If that line is closed, or you are in danger tonight: {crisis.emergency}.
          </p>
        </section>

        <section className="border-t border-border pt-10">
          <Eyebrow>Your account</Eyebrow>
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <SignOutButton />
            <Link href="/delete-account" className="text-sm text-muted underline-offset-4 hover:text-alert hover:underline">
              Delete your account
            </Link>
          </div>
        </section>
      </div>
    </Shell>
  );
}
