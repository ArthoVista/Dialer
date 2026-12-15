"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  changePasswordAction,
  updateProfileAction,
} from "@/lib/actions/profile";
import { initialActionState } from "@/lib/actions/types";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1.5 text-xs text-destructive" role="alert">
      {message}
    </p>
  );
}

function StatusMessage({
  state,
}: {
  state: { status: "idle" | "success" | "error"; message?: string };
}) {
  if (!state.message) return null;

  return (
    <div
      role={state.status === "error" ? "alert" : "status"}
      className={
        state.status === "success"
          ? "rounded-lg border border-success/20 bg-success/10 px-3 py-2 text-[13px] text-success"
          : "rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
      }
    >
      {state.message}
    </div>
  );
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="accent" disabled={pending}>
      {pending ? (
        <>
          <Loader2 aria-hidden="true" className="animate-spin" />
          Saving…
        </>
      ) : (
        label
      )}
    </Button>
  );
}

export function ProfileDetailsForm({
  defaultValues,
}: {
  defaultValues: { name: string; phone: string; email: string };
}) {
  const [state, formAction] = useActionState(
    updateProfileAction,
    initialActionState,
  );

  return (
    <form action={formAction} className="space-y-4 px-5 py-4" noValidate>
      <StatusMessage state={state} />

      <div>
        <label
          htmlFor="profile-name"
          className="mb-1.5 block text-[13px] font-medium text-foreground"
        >
          Full name
        </label>
        <Input
          id="profile-name"
          name="name"
          defaultValue={defaultValues.name}
          autoComplete="name"
          required
          aria-invalid={Boolean(state.fieldErrors?.name)}
        />
        <FieldError message={state.fieldErrors?.name} />
      </div>

      <div>
        <label
          htmlFor="profile-phone"
          className="mb-1.5 block text-[13px] font-medium text-foreground"
        >
          Phone
        </label>
        <Input
          id="profile-phone"
          name="phone"
          type="tel"
          defaultValue={defaultValues.phone}
          autoComplete="tel"
          required
          aria-invalid={Boolean(state.fieldErrors?.phone)}
        />
        <FieldError message={state.fieldErrors?.phone} />
      </div>

      <div>
        <label
          htmlFor="profile-email"
          className="mb-1.5 block text-[13px] font-medium text-foreground"
        >
          Email
        </label>
        <Input
          id="profile-email"
          type="email"
          defaultValue={defaultValues.email}
          readOnly
          disabled
          aria-describedby="profile-email-note"
        />
        <p
          id="profile-email-note"
          className="mt-1.5 text-[11px] leading-5 text-muted-foreground"
        >
          Email changes must be made by an administrator.
        </p>
      </div>

      <div className="flex justify-end pt-1">
        <SubmitButton label="Save profile" />
      </div>
    </form>
  );
}

function PasswordInput({
  id,
  name,
  label,
  autoComplete,
  error,
}: {
  id: string;
  name: string;
  label: string;
  autoComplete: string;
  error?: string;
}) {
  const [visible, setVisible] = React.useState(false);

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-[13px] font-medium text-foreground"
      >
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="pr-10"
        />
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          {visible ? (
            <EyeOff aria-hidden="true" className="size-4" />
          ) : (
            <Eye aria-hidden="true" className="size-4" />
          )}
        </button>
      </div>
      <div id={`${id}-error`}>
        <FieldError message={error} />
      </div>
    </div>
  );
}

export function ChangePasswordForm() {
  const formRef = React.useRef<HTMLFormElement>(null);
  const [state, formAction] = useActionState(
    changePasswordAction,
    initialActionState,
  );

  React.useEffect(() => {
    if (state.status === "success") {
      formRef.current?.reset();
    }
  }, [state.status]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="space-y-4 px-5 py-4"
      noValidate
    >
      <StatusMessage state={state} />

      <PasswordInput
        id="current-password"
        name="currentPassword"
        label="Current password"
        autoComplete="current-password"
        error={state.fieldErrors?.currentPassword}
      />
      <PasswordInput
        id="new-password"
        name="newPassword"
        label="New password"
        autoComplete="new-password"
        error={state.fieldErrors?.newPassword}
      />
      <PasswordInput
        id="confirm-password"
        name="confirmPassword"
        label="Confirm new password"
        autoComplete="new-password"
        error={state.fieldErrors?.confirmPassword}
      />

      <p className="text-[11px] leading-5 text-muted-foreground">
        Use at least 12 characters. Changing your password signs out your other
        sessions.
      </p>

      <div className="flex justify-end pt-1">
        <SubmitButton label="Change password" />
      </div>
    </form>
  );
}
