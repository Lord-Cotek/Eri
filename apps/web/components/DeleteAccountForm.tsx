"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { deleteAccountAction } from "@/app/actions/account";
import type { ActionState } from "@/app/actions/covenant";
import { Button, Field, Notice, inputClass } from "@/components/ui";
import { keepFields } from "@/lib/forms";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" disabled={pending}>
      {pending ? "Deleting" : "Delete my account"}
    </Button>
  );
}

export function DeleteAccountForm() {
  const [state, action] = useActionState<ActionState, FormData>(deleteAccountAction, {});
  return (
    <form action={action} onSubmit={keepFields(action)} className="max-w-prose space-y-5 border border-alert/40 p-6">
      <p className="text-sm text-ink">This happens at once and cannot be undone.</p>
      <Field label='Type "DELETE" to confirm'>
        <input type="text" name="confirm" autoComplete="off" className={inputClass} />
      </Field>
      {state.error && <Notice tone="alert">{state.error}</Notice>}
      <Submit />
    </form>
  );
}
