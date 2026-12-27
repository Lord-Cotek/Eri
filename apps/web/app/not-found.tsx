import type { Metadata } from "next";

import { PublicPage } from "@/components/PublicPage";
import { Button, Eyebrow } from "@/components/ui";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <PublicPage>
      <Eyebrow>Not found</Eyebrow>
      <h1 className="mt-5 font-serif text-3xl">There is nothing at this address.</h1>
      <p className="mt-4 max-w-prose text-sm text-muted">
        The link may be old, or typed wrong. If it came in an email, open the newest one.
      </p>
      <div className="mt-8">
        <Button href="/">Go to the start</Button>
      </div>
    </PublicPage>
  );
}
