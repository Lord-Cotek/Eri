import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ALLY_OUTCOME_COPY, EVENT_CATEGORY_LABELS } from "@eri/protocol";

import { Shell } from "@/components/Shell";
import { StillHereButton } from "@/components/StillHereButton";
import { Card, Eyebrow, Notice, TONE_TEXT, type Tone } from "@/components/ui";
import { currentUserId } from "@/lib/auth";
import { allyCovenants, displayName } from "@/lib/covenant";
import { allyTimeline, coverageFor, latestDigest, openSilences, recentGaps } from "@/lib/queries";
import { gapLine } from "@/lib/gap-lines";
import { dayAndTime, longDate, wentOnFor, zoneOf } from "@/lib/time";
import { simulatorEnabled } from "@/lib/dev-simulator";

export const metadata: Metadata = { title: "Ally", robots: { index: false } };
export const dynamic = "force-dynamic";

const OUTCOME_TONE: Record<"DISCLOSED" | "CONTESTED" | "LAPSED", Tone> = {
  DISCLOSED: "sage",
  CONTESTED: "steel",
  LAPSED: "amber",
};

/**
 * The ally's surface. A rhythm, not a feed.
 *
 * This is the half every competitor gets wrong — allies stop reading reports
 * within about six weeks — so the page is built around one question rather
 * than a list. The timeline is underneath it, sober and small, and it contains
 * resolved events only. There is nothing on this page during a grace window.
 */
export default async function AllyPage(props: { searchParams: Promise<{ with?: string; declined?: string }> }) {
  const query = await props.searchParams;
  const userId = await currentUserId();
  if (!userId) redirect("/signin?callbackUrl=/ally");

  // Usually one. A man asked by two friends sees one at a time and picks.
  const covenants = await allyCovenants(userId);
  const covenant = covenants.find((candidate) => candidate.id === query.with) ?? covenants[0];

  const declinedNotice = query.declined ? (
    <div className="mb-10 max-w-prose">
      <Notice tone="steel">You declined. He has been told, and nothing else will happen.</Notice>
    </div>
  ) : null;

  if (!covenant) {
    return (
      <Shell active="/ally" showSimulator={simulatorEnabled()}>
        {declinedNotice}
        <div className="rise max-w-prose">
          <Eyebrow>Ally</Eyebrow>
          <h1 className="mt-5 font-serif text-3xl">{query.declined ? "You are nobody's ally right now." : "Nobody has asked you yet."}</h1>
          <p className="mt-4 text-sm text-muted">
            An ally is invited by the man himself. If someone has asked you, the invitation arrived by email
            with a link.
          </p>
        </div>
      </Shell>
    );
  }

  const subject = displayName(covenant.subject);
  // His clock, not the ally's: a late hour is late where he is.
  const zone = zoneOf(covenant.subject);

  if (covenant.status === "REVOKED") {
    return (
      <Shell active="/ally" showSimulator={simulatorEnabled()}>
        <div className="rise max-w-prose">
          <Eyebrow>Ended</Eyebrow>
          <h1 className="mt-5 font-serif text-3xl">
            {covenant.revokedBy === "SUBJECT" ? `${subject} ended the covenant.` : `You stepped down as ${subject}'s ally.`}
          </h1>
          <p className="mt-4 text-sm text-muted">
            {covenant.revokedAt ? `On ${longDate(covenant.revokedAt, zone)}. ` : ""}
            {covenant.revokedBy === "SUBJECT"
              ? "He was within his rights to do that at any time, and you were told because he did. "
              : "You were within your rights to do that at any time, and he was told because you did. "}
            No further events will reach you.
          </p>
          <p className="mt-4 text-sm text-muted">
            The record of what came before is not deleted. Nothing here is.
          </p>
        </div>
      </Shell>
    );
  }

  const [digest, timeline, silences, coverage, gaps] = await Promise.all([
    latestDigest(covenant.id, userId),
    allyTimeline(covenant.id, userId),
    openSilences(covenant.id),
    coverageFor(covenant.id),
    recentGaps(covenant.id),
  ]);

  return (
    <Shell active="/ally" showSimulator={simulatorEnabled()}>
      {declinedNotice}
      <div className="rise space-y-12">
        {covenants.length > 1 && (
          <nav aria-label="Whose ally" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            {covenants.map((candidate) => (
              <Link
                key={candidate.id}
                href={`/ally?with=${candidate.id}`}
                aria-current={candidate.id === covenant.id ? "page" : undefined}
                className={
                  candidate.id === covenant.id ? "text-steel" : "text-muted underline-offset-4 hover:text-ink hover:underline"
                }
              >
                {displayName(candidate.subject)}
              </Link>
            ))}
          </nav>
        )}

        {/* ── Whose page this is. One line, so the question stays on top. ── */}
        <p className="max-w-prose text-sm text-muted">
          You are <span className="text-ink">{subject}</span>&apos;s ally. This page is about him, and what he agreed you
          would be told.
        </p>

        {/* ── The question. The top of the page, always. ───────────── */}
        <section>
          <Eyebrow>Ask him this week</Eyebrow>
          {digest ? (
            <Card tone="steel" className="mt-4 p-8">
              <h1 className="font-serif text-2xl leading-snug">{digest.questionText}</h1>
              <p className="mt-6 text-sm text-muted">{digest.summaryText}</p>
              <div className="mt-6 border-t border-border pt-4">
                <StillHereButton key={digest.id} digestId={digest.id} acknowledged={digest.acknowledged} />
              </div>
            </Card>
          ) : (
            <Card className="mt-4 p-8">
              <h1 className="font-serif text-2xl leading-snug">How has this week actually been?</h1>
              <p className="mt-6 text-sm text-muted">
                The first digest arrives at the end of the week. Until then, that question is as good as any.
              </p>
            </Card>
          )}
        </section>

        {/* ── Silence ──────────────────────────────────────────────── */}
        {silences.filter((s) => s.severity === "ALERT").length > 0 && (
          <section>
            <Eyebrow>
              {silences.some((s) => s.severity === "ALERT" && s.kind === "QUIET")
                ? "A device went quiet"
                : "A device cannot see"}
            </Eyebrow>
            <div className="mt-4 space-y-3">
              {silences
                .filter((s) => s.severity === "ALERT")
                .map((silence) => (
                  <Notice key={silence.id} tone="alert">
                    {silence.kind === "NOT_WATCHING"
                      ? `${silence.device.label} is checking in, but Ẹ̀rí has not been able to see its screen since ${dayAndTime(silence.startedAt, zone)}. Android makes him allow it again after a restart or a lock. He may not have got to it, or he may have chosen not to. Ẹ̀rí cannot tell which.`
                      : `${silence.device.label} has not reported since ${dayAndTime(silence.startedAt, zone)}. That may be a flat battery, a lost phone, or the app being gone. Ẹ̀rí cannot tell which.`}
                  </Notice>
                ))}
            </div>
          </section>
        )}

        {/* ── Gaps. What the phone itself counted. ─────────────────── */}
        {gaps.length > 0 && (
          <section>
            <Eyebrow>When it could not see</Eyebrow>
            <div className="mt-4 space-y-3">
              {gaps.map((gap) => (
                <Notice key={gap.id} tone={gap.endedAt ? "steel" : "alert"}>
                  {gapLine(gap, gap.device.label, zone)}
                </Notice>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">
              The last seven days. It never says what was open, because Ẹ̀rí does not know. A locked phone and a night
              do not count.
            </p>
          </section>
        )}

        {/* ── The timeline. Resolved events only. ──────────────────── */}
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <Eyebrow>What has been reported</Eyebrow>
            <span className="text-xs text-muted">Category and time only, on his clock. Never the content.</span>
          </div>

          {!coverage.hasDevices && (
            <div className="mt-4">
              <Notice tone="alert">
                None of {subject}&apos;s devices is registered right now, so nothing can be reported from here.
              </Notice>
            </div>
          )}

          {coverage.caveats.length > 0 && (
            <div className="mt-4 space-y-3">
              {coverage.caveats.map((caveat) => (
                <Notice key={caveat} tone="steel">
                  {caveat}
                </Notice>
              ))}
            </div>
          )}

          {timeline.length === 0 ? (
            <Card className="mt-4 p-8">
              <p className="text-sm text-muted">
                Nothing has been reported. When something is, it appears here: a category, a time, and whether
                he came forward. Until then this page is quiet, and its quiet tells you nothing either way.
              </p>
            </Card>
          ) : (
            <ul className="mt-4 divide-y divide-border border border-border">
              {timeline.map((entry) => (
                <li key={entry.id} className="px-6 py-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <span className={`text-sm ${TONE_TEXT[OUTCOME_TONE[entry.state]]}`}>
                      {ALLY_OUTCOME_COPY[entry.state]}
                    </span>
                    <span className="font-mono text-xs text-muted">{dayAndTime(entry.occurredAt, zone)}</span>
                  </div>

                  <p className="mt-2 text-xs uppercase tracking-[0.15em] text-muted">
                    {EVENT_CATEGORY_LABELS[entry.category]}
                  </p>

                  {wentOnFor(entry) && <p className="mt-2 text-xs text-muted">{wentOnFor(entry)}</p>}

                  {entry.disclosureNote && (
                    <p className="mt-4 border-l-2 border-sage/40 pl-4 text-sm text-ink">
                      {entry.disclosureNote}
                    </p>
                  )}

                  <div className="mt-4">
                    <StillHereButton eventId={entry.id} acknowledged={entry.acknowledged} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── Guidance ─────────────────────────────────────────────── */}
        <section className="border-t border-border pt-10">
          <Eyebrow>Being an ally</Eyebrow>
          <div className="mt-5 grid gap-8 sm:grid-cols-2">
            <div className="max-w-prose space-y-3 text-sm text-muted">
              <p className="text-ink">What helps</p>
              <p>
                Ask the question. Ask it once, in person or on the phone, and then listen to the whole answer
                without solving it.
              </p>
              <p>
                When he came forward himself, say that you noticed. Not "well done" — he did a normal thing that
                honesty requires. Just that you saw it.
              </p>
              <p>Keep showing up in the weeks when nothing happens. Those are most of the weeks.</p>
            </div>

            <div className="max-w-prose space-y-3 text-sm text-muted">
              <p className="text-ink">What is not yours</p>
              <p>
                You are not his counsellor, not his pastor, and not responsible for his choices. You cannot
                want this for him harder than he wants it.
              </p>
              <p>
                Do not interrogate him about what it was. You do not know, and neither does anyone else — that
                is the design, not a limitation.
              </p>
              <p>
                Do not read a quiet week as a report card. Ẹ̀rí sees what his devices can see and no more, and
                on iPhone that is only attempts it blocked. Silence here means silence here.
              </p>
              <p>
                If he tells you he is in real trouble, that is bigger than this app. Get him to a person: his
                pastor, his doctor, a crisis line.
              </p>
            </div>
          </div>
        </section>
      </div>
    </Shell>
  );
}
