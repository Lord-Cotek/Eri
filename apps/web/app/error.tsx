"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";

import { PublicPage } from "@/components/PublicPage";
import { Button, Eyebrow } from "@/components/ui";

/** When a page cannot be made. Says what is known, and does not guess at more. */
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();

  // `reset` alone draws the same failure again. The page has to be fetched too.
  const again = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <PublicPage>
      <Eyebrow>Something went wrong</Eyebrow>
      <h1 className="mt-5 font-serif text-3xl">This page could not be opened.</h1>
      <p className="mt-4 max-w-prose text-sm text-muted">
        The fault is ours. If you were sending something, open the page again before you send it a second time, and see
        whether it went.
      </p>
      <div className="mt-8">
        <Button onClick={again}>Try again</Button>
      </div>
    </PublicPage>
  );
}
