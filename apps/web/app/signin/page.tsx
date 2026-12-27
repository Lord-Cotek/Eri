import type { Metadata } from "next";
import Link from "next/link";

import { SignInForm } from "@/components/SignInForm";
import { EriMark } from "@/components/ui/EriMark";
import { Eyebrow, Notice } from "@/components/ui";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

/**
 * What went wrong, said so he can do something about it. NextAuth sends only a
 * code; the ones not listed here all come to the same advice.
 */
const ERRORS: Record<string, string> = {
  Verification: "That link has already been used, or it has expired. Ask for a new one.",
  TooMany: "Too many links have been asked for. Wait fifteen minutes, then try again.",
  EmailSignin: "The link could not be sent. Check the address and try again.",
};

export default async function SignIn(props: {
  searchParams: Promise<{ sent?: string; callbackUrl?: string; error?: string }>;
}) {
  const searchParams = await props.searchParams;
  const error = searchParams.error
    ? (ERRORS[searchParams.error] ?? "That did not work. Ask for a new link.")
    : undefined;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <div className="rise">
        <Link href="/" className="inline-flex items-center gap-3 text-muted transition-colors hover:text-ink">
          <EriMark size={20} className="text-steel" />
          <Eyebrow>Ẹ̀rí</Eyebrow>
        </Link>

        {searchParams.sent ? (
          <>
            <h1 className="mt-10 font-serif text-3xl">Check your inbox.</h1>
            <p className="mt-4 text-sm text-muted">
              A sign-in link has been sent. It is good once, and it expires.
            </p>
          </>
        ) : (
          <>
            <h1 className="mt-10 font-serif text-3xl">Sign in.</h1>
            <p className="mt-4 text-sm text-muted">
              No password. A link arrives by email and signs you in.
            </p>
            <div className="mt-10">
              {error && (
                <div className="mb-6">
                  <Notice tone="alert">{error}</Notice>
                </div>
              )}
              <SignInForm callbackUrl={searchParams.callbackUrl ?? "/subject"} />
            </div>
          </>
        )}

        <p className="mt-10 text-xs text-muted">
          Ẹ̀rí is for two consenting adults. Nobody may install it on anyone else.
        </p>
      </div>
    </main>
  );
}
