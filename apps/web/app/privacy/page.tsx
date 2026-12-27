import type { Metadata } from "next";

import { Markdown } from "@/components/Markdown";
import { PublicPage } from "@/components/PublicPage";
import { PRIVACY_VERSION, privacyPolicy } from "@/lib/legal";
import { siteUrl } from "@/lib/env";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "What Ẹ̀rí collects, who can see it, and the far longer list of what it never collects. Detection happens on your device; no image, address or page text is ever transmitted.",
  alternates: { canonical: `${siteUrl()}/privacy` },
  // Public and indexable on purpose: both app stores require a privacy policy
  // reachable without signing in.
  robots: { index: true, follow: true },
};

export default function PrivacyPage() {
  return (
    <PublicPage note={`Version ${PRIVACY_VERSION}`}>
      <Markdown source={privacyPolicy()} />
    </PublicPage>
  );
}
