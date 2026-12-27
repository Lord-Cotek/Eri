import Link from "next/link";

import { EriMark } from "@/components/ui/EriMark";
import { CotekEyebrow, Eyebrow } from "@/components/ui";

/**
 * The frame for pages anyone may read without an account: the privacy policy,
 * the terms, and how to delete an account.
 *
 * Deliberately outside `Shell`: they must render for a store reviewer, or a man
 * deciding whether to install this at all.
 */
export function PublicPage({ note, children }: { note?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-6 px-6 py-5">
          <Link href="/" className="flex items-center gap-3 text-ink transition-colors hover:text-steel">
            <EriMark size={22} className="text-steel" title="Ẹ̀rí" />
            <span className="font-serif text-lg">Ẹ̀rí</span>
          </Link>
          {note && <Eyebrow>{note}</Eyebrow>}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-16">{children}</main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-10 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <CotekEyebrow />
          <PublicLinks />
        </div>
      </footer>
    </div>
  );
}

/** The three public documents, linked from every footer. */
export function PublicLinks() {
  const cls = "underline-offset-4 hover:text-ink hover:underline";
  return (
    <div className="flex flex-wrap items-center gap-5">
      <Link href="/terms" className={cls}>
        Terms
      </Link>
      <Link href="/privacy" className={cls}>
        Privacy
      </Link>
      <Link href="/delete-account" className={cls}>
        Delete an account
      </Link>
    </div>
  );
}
