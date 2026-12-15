"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Eye, EyeOff, Loader2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createUserAction } from "@/lib/actions/users";
import { initialActionState } from "@/lib/actions/types";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/roles";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none transition-colors hover:border-input focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" variant="accent" disabled={pending}>
      {pending ? (
        <>
          <Loader2 aria-hidden="true" className="animate-spin" />
          Creating…
        </>
      ) : (
        "Create user"
      )}
    </Button>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1.5 text-xs text-destructive" role="alert">
      {message}
    </p>
  );
}

export function UserCreateDialog({ roles }: { roles: Role[] }) {
  const [open, setOpen] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [state, formAction] = useActionState(
    createUserAction,
    initialActionState,
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="accent">
          <Plus aria-hidden="true" />
          Add user
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add user</DialogTitle>
          <DialogDescription>
            Create an account with an initial password. Share it through a secure
            channel; the user can change it from their profile.
          </DialogDescription>
        </DialogHeader>

        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
          >
            {state.message}
          </div>
        ) : null}

        <form action={formAction} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="create-name"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Full name
            </label>
            <Input
              id="create-name"
              name="name"
              autoComplete="name"
              placeholder="Priya Sharma"
              required
              aria-invalid={Boolean(state.fieldErrors?.name)}
            />
            <FieldError message={state.fieldErrors?.name} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="create-email"
                className="mb-1.5 block text-[13px] font-medium text-foreground"
              >
                Email
              </label>
              <Input
                id="create-email"
                name="email"
                type="email"
                autoComplete="off"
                placeholder="priya@arthovista.test"
                required
                aria-invalid={Boolean(state.fieldErrors?.email)}
              />
              <FieldError message={state.fieldErrors?.email} />
            </div>
            <div>
              <label
                htmlFor="create-phone"
                className="mb-1.5 block text-[13px] font-medium text-foreground"
              >
                Phone
              </label>
              <Input
                id="create-phone"
                name="phone"
                type="tel"
                autoComplete="off"
                placeholder="+91 98765 43210"
                required
                aria-invalid={Boolean(state.fieldErrors?.phone)}
              />
              <FieldError message={state.fieldErrors?.phone} />
            </div>
          </div>

          <div>
            <label
              htmlFor="create-role"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Role
            </label>
            <select
              id="create-role"
              name="role"
              defaultValue="AGENT"
              className={selectClassName}
              required
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]} — {ROLE_DESCRIPTIONS[role]}
                </option>
              ))}
            </select>
            <FieldError message={state.fieldErrors?.role} />
          </div>

          <div>
            <label
              htmlFor="create-password"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Initial password
            </label>
            <div className="relative">
              <Input
                id="create-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="At least 12 characters"
                required
                aria-invalid={Boolean(state.fieldErrors?.password)}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                {showPassword ? (
                  <EyeOff aria-hidden="true" className="size-4" />
                ) : (
                  <Eye aria-hidden="true" className="size-4" />
                )}
              </button>
            </div>
            <FieldError message={state.fieldErrors?.password} />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <SubmitButton />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
