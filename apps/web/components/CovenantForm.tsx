"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { GRACE_WINDOW_DEFAULT_MINUTES, GRACE_WINDOW_MAX_MINUTES, GRACE_WINDOW_MIN_MINUTES } from "@eri/protocol";

import { createCovenantAction, type ActionState } from "@/app/actions/covenant";
import { Field, Notice, inputClass } from "@/components/ui";
import { keepFields } from "@/lib/forms";

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex items-center justify-center border border-steel px-5 py-2.5 text-sm text-steel transition-colors duration-200 ease-editorial hover:bg-steel hover:text-bg disabled:opacity-40"
    >
      {pending ? "Working" : children}
    </button>
  );
}

export function CovenantForm({ name }: { name: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(createCovenantAction, {});

  return (
    <form action={action} onSubmit={keepFields(action)} className="max-w-prose space-y-8">
      <Field label="Your name" hint="So the invitation says who is asking. Without it he sees the first part of your email address.">
        <input
          type="text"
          name="name"
          defaultValue={name ?? ""}
          maxLength={40}
          autoComplete="name"
          className={inputClass}
        />
      </Field>

      <Field label="Your ally's email" hint="He does not need an account. The link signs him in.">
        <input type="email" name="allyEmail" required placeholder="him@example.com" className={inputClass} />
      </Field>

      <Field
        label="Grace window"
        hint={`How long you get to speak first, in minutes. ${GRACE_WINDOW_MIN_MINUTES}–${GRACE_WINDOW_MAX_MINUTES}. You can change it later, and he is told when you do.`}
      >
        <input
          type="number"
          name="graceWindowMinutes"
          min={GRACE_WINDOW_MIN_MINUTES}
          max={GRACE_WINDOW_MAX_MINUTES}
          defaultValue={GRACE_WINDOW_DEFAULT_MINUTES}
          className={inputClass}
        />
      </Field>

      <label className="flex max-w-prose items-start gap-3 text-sm text-muted">
        <input type="checkbox" name="agree" className="mt-1 accent-[color:var(--steel)]" />
        <span>
          I am over 18, I am entering this freely, and I have read the terms above. I understand that ending
          this covenant will notify my ally immediately.
        </span>
      </label>

      {state.error && <Notice tone="alert">{state.error}</Notice>}

      <Submit>Sign and send the invitation</Submit>
    </form>
  );
}
