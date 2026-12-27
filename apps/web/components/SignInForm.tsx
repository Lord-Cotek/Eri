"use client";

import { useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { Button, Notice, inputClass } from "@/components/ui";

export function SignInForm({ callbackUrl = "/subject" }: { callbackUrl?: string }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    if (!email || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await signIn("email", { email: email.trim(), redirect: false, callbackUrl });
      if (result?.error) {
        setProblem(
          result.error === "TooMany"
            ? "Too many links have been asked for. Wait fifteen minutes, then try again."
            : "The link could not be sent. Check the address and try again.",
        );
      } else {
        setSent(true);
      }
    } catch {
      setProblem("The link could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <p className="text-sm text-muted">
        A sign-in link is on its way to <span className="text-ink">{email}</span>. If it is not there in a minute,
        look in spam.
      </p>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        required
        autoComplete="email"
        placeholder="you@example.com"
        aria-label="Email address"
        className={inputClass}
      />
      {problem && <Notice tone="alert">{problem}</Notice>}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Sending" : "Send a sign-in link"}
      </Button>
    </form>
  );
}

export function SignOutButton() {
  return (
    <Button variant="ghost" onClick={() => signOut({ callbackUrl: "/" })}>
      Sign out
    </Button>
  );
}
