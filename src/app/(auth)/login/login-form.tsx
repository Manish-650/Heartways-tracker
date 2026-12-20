"use client";
import { ActionForm } from "@/components/action-form";
import { useActionState, useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { signIn, signUp, type AuthState } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [inState, inAction, inPending] = useActionState<AuthState, FormData>(signIn, {});
  const [upState, upAction, upPending] = useActionState<AuthState, FormData>(signUp, {});
  const state = mode === "in" ? inState : upState;
  const pending = mode === "in" ? inPending : upPending;

  return (
    <ActionForm action={mode === "in" ? inAction : upAction} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      {mode === "up" && (
        <Field label="Your name" required>
          <Input name="full_name" autoComplete="name" required />
        </Field>
      )}
      <Field label="Email" required>
        <Input name="email" type="email" autoComplete="email" inputMode="email" required />
      </Field>
      <Field label="Password" required hint={mode === "up" ? "At least 8 characters." : undefined}>
        <Input name="password" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} minLength={8} required />
      </Field>
      {state.error && <Alert tone="red">{state.error}</Alert>}
      {state.message && <Alert tone="green">{state.message}</Alert>}
      <Button className="w-full" disabled={pending}>
        {pending ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
      </Button>
      <p className="text-center text-xs text-slate-500">
        {mode === "in" ? (
          <>
            First time here?{" "}
            <button type="button" className="font-medium text-navy-700 underline" onClick={() => setMode("up")}>
              Create an account
            </button>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <button type="button" className="font-medium text-navy-700 underline" onClick={() => setMode("in")}>
              Sign in
            </button>
          </>
        )}
      </p>
      {mode === "up" && (
        <p className="text-center text-xs text-slate-500">
          The first account becomes the owner. Later accounts stay locked until the owner approves them.
        </p>
      )}
    </ActionForm>
  );
}
