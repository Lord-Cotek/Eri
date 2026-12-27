import { startTransition, type FormEvent } from "react";

/**
 * Submit a form without emptying it.
 *
 * React clears a form's fields once its action finishes, including when the
 * action came back with a complaint. A man who forgot to tick a box would find
 * his ally's address gone. Submitting this way leaves what he typed where it
 * is, and `useFormStatus` still knows the form is busy.
 */
export function keepFields(action: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
}
