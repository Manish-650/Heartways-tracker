"use client";
import { startTransition, type FormHTMLAttributes } from "react";

/**
 * A <form> that submits to a server action WITHOUT React's automatic reset, so whatever the person typed
 * stays on screen when the server returns a validation error.
 */
export function ActionForm({
  action,
  children,
  ...props
}: Omit<FormHTMLAttributes<HTMLFormElement>, "action" | "onSubmit"> & { action: (fd: FormData) => void }) {
  return (
    <form
      {...props}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      {children}
    </form>
  );
}
