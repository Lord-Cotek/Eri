import type { Metadata } from "next";

import { Markdown } from "@/components/Markdown";
import { PublicPage } from "@/components/PublicPage";
import { Button } from "@/components/ui";
import { TERMS_VERSION, covenantTerms } from "@/lib/covenant";
import { siteUrl } from "@/lib/env";

export const metadata: Metadata = {
  title: "The covenant terms",
  description: "What each man agrees to, in full, before either of them signs anything.",
  alternates: { canonical: `${siteUrl()}/terms` },
};

/**
 * The terms, readable without signing in.
 *
 * "Read the terms first" used to lead to a page that asked for an email address
 * before showing them, which is the wrong way round for a thing a man is being
 * asked to sign.
 */
export default function TermsPage() {
  return (
    <PublicPage note={`Version ${TERMS_VERSION}`}>
      <Markdown source={covenantTerms()} />
      <div className="mt-12">
        <Button href="/covenant/new">Start a covenant</Button>
      </div>
    </PublicPage>
  );
}
