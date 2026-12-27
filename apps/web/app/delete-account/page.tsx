import type { Metadata } from "next";

import { DeleteAccountForm } from "@/components/DeleteAccountForm";
import { PublicPage } from "@/components/PublicPage";
import { Button, Eyebrow, Notice } from "@/components/ui";
import { accountStanding } from "@/lib/account";
import { currentUserId } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { SUPPORT_EMAIL } from "@/lib/legal";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = {
  title: "Delete your Ẹ̀rí account",
  description: "How to delete an Ẹ̀rí account, and exactly what is deleted with it.",
  alternates: { canonical: `${siteUrl()}/delete-account` },
};
export const dynamic = "force-dynamic";

/**
 * Deleting an account.
 *
 * Public, because both stores want an address a man can reach without the app
 * and without signing in first. What he can do here depends on whether another
 * man is part of the record — see lib/account.ts for why.
 */
export default async function DeleteAccountPage(props: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await props.searchParams;
  const userId = await currentUserId();

  if (done && !userId) {
    return (
      <PublicPage>
        <Eyebrow>Done</Eyebrow>
        <h1 className="mt-5 font-serif text-3xl">Your account is gone.</h1>
        <p className="mt-4 max-w-prose text-sm text-muted">
          Your email address, your name and everything attached to them were deleted just now. There is nothing left
          to sign in to.
        </p>
      </PublicPage>
    );
  }

  const [standing, me] = userId
    ? await Promise.all([
        accountStanding(userId),
        prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
      ])
    : [null, null];

  const byHand = (
    <p className="mt-4 max-w-prose text-sm text-muted">
      Write to{" "}
      <a
        href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Delete my Ẹ̀rí account")}`}
        className="text-steel underline-offset-4 hover:underline"
      >
        {SUPPORT_EMAIL}
      </a>{" "}
      from the address on the account. We will delete it by hand and tell you when it is done.
    </p>
  );

  return (
    <PublicPage>
      <Eyebrow>Your account</Eyebrow>
      <h1 className="mt-5 font-serif text-3xl">Delete your Ẹ̀rí account.</h1>

      <section className="mt-8 max-w-prose space-y-3 text-sm text-muted">
        <p className="text-ink">What is deleted</p>
        <p>
          Your email address and name, your sign-in sessions, your devices, your events and any notes you wrote, your
          circumstance signals, your covenant record, and the notifications kept for you.
        </p>
        <p>What cannot be taken back: an email that has already been sent, to you or to the other man.</p>
      </section>

      <section className="mt-10 border-t border-border pt-10">
        {!standing && (
          <>
            <p className="max-w-prose text-sm text-muted">
              Sign in first, so we know the account is yours. If you were never in a covenant that both men signed, you
              can delete everything yourself, at once.
            </p>
            <div className="mt-6">
              <Button href={`/signin?callbackUrl=${encodeURIComponent("/delete-account")}`}>Sign in to delete it</Button>
            </div>
            <p className="mt-10 max-w-prose text-sm text-ink">If you cannot sign in, or another man was in it with you</p>
            {byHand}
          </>
        )}

        {standing === "ALONE" && (
          <>
            <p className="max-w-prose text-sm text-muted">
              You are signed in as <span className="break-all text-ink">{me?.email}</span>. Nobody else is part of your
              record, so you can do this yourself. An invitation nobody has answered stops working.
            </p>
            <div className="mt-6">
              <DeleteAccountForm />
            </div>
          </>
        )}

        {standing === "IN_COVENANT" && (
          <>
            <Notice tone="steel">You are in a covenant that is still open.</Notice>
            <p className="mt-4 max-w-prose text-sm text-muted">
              End it first, in Settings. The other man is told at once, as you both agreed.
            </p>
            <div className="mt-6">
              <Button href="/settings">Go to settings</Button>
            </div>
            <p className="mt-10 max-w-prose text-sm text-ink">Then ask us to delete the account</p>
            {byHand}
          </>
        )}

        {standing === "HAS_HISTORY" && (
          <>
            <p className="max-w-prose text-sm text-muted">
              Another man was in a covenant with you, so its record belongs to more than one person. Deleting it is done
              by hand for now.
            </p>
            {byHand}
          </>
        )}
      </section>
    </PublicPage>
  );
}
