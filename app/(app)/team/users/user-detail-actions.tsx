"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, Loader2, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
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
import { resetUserPasswordAction, updateUserAction } from "@/lib/actions/users";
import { initialActionState } from "@/lib/actions/types";
import { toggleUserActiveAction } from "@/lib/actions/users";
import { ROLE_LABELS, type Role } from "@/lib/roles";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1.5 text-xs text-destructive" role="alert">
      {message}
    </p>
  );
}

function PendingSubmit({ label }: { label: string }) {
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

export function EditUserDialog({
  userId,
  defaultValues,
  roles,
}: {
  userId: string;
  defaultValues: { name: string; email: string; phone: string; role: Role };
  roles: Role[];
}) {
  const [open, setOpen] = React.useState(false);
  const [state, formAction] = useActionState(updateUserAction, initialActionState);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Pencil aria-hidden="true" />
          Edit user
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription>
            Changes are audited. Role changes take effect on the user&apos;s next
            session check.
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
          <input type="hidden" name="userId" value={userId} />

          <div>
            <label
              htmlFor="edit-name"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Full name
            </label>
            <Input
              id="edit-name"
              name="name"
              defaultValue={defaultValues.name}
              required
              aria-invalid={Boolean(state.fieldErrors?.name)}
            />
            <FieldError message={state.fieldErrors?.name} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-email"
                className="mb-1.5 block text-[13px] font-medium text-foreground"
              >
                Email
              </label>
              <Input
                id="edit-email"
                name="email"
                type="email"
                defaultValue={defaultValues.email}
                required
                aria-invalid={Boolean(state.fieldErrors?.email)}
              />
              <FieldError message={state.fieldErrors?.email} />
            </div>
            <div>
              <label
                htmlFor="edit-phone"
                className="mb-1.5 block text-[13px] font-medium text-foreground"
              >
                Phone
              </label>
              <Input
                id="edit-phone"
                name="phone"
                type="tel"
                defaultValue={defaultValues.phone}
                required
                aria-invalid={Boolean(state.fieldErrors?.phone)}
              />
              <FieldError message={state.fieldErrors?.phone} />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-role"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Role
            </label>
            <select
              id="edit-role"
              name="role"
              defaultValue={defaultValues.role}
              className={selectClassName}
              required
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            <FieldError message={state.fieldErrors?.role} />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <PendingSubmit label="Save changes" />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ResetPasswordDialog({
  userId,
  userName,
}: {
  userId: string;
  userName: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [state, formAction] = useActionState(
    resetUserPasswordAction,
    initialActionState,
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <KeyRound aria-hidden="true" />
          Reset password
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>
            Set a new password for {userName}. All of their sessions end
            immediately.
          </DialogDescription>
        </DialogHeader>

        {state.status === "success" ? (
          <div
            role="status"
            className="rounded-lg border border-success/20 bg-success/10 px-3 py-2 text-[13px] text-success"
          >
            {state.message}
          </div>
        ) : null}

        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
          >
            {state.message}
          </div>
        ) : null}

        <form action={formAction} className="space-y-4" noValidate>
          <input type="hidden" name="userId" value={userId} />

          <div>
            <label
              htmlFor="reset-password"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              New password
            </label>
            <div className="relative">
              <Input
                id="reset-password"
                name="newPassword"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                aria-invalid={Boolean(state.fieldErrors?.newPassword)}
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
            <FieldError message={state.fieldErrors?.newPassword} />
          </div>

          <div>
            <label
              htmlFor="reset-confirm"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Confirm new password
            </label>
            <Input
              id="reset-confirm"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              aria-invalid={Boolean(state.fieldErrors?.confirmPassword)}
            />
            <FieldError message={state.fieldErrors?.confirmPassword} />
          </div>

          <p className="text-[11px] leading-5 text-muted-foreground">
            Share the new password through a secure channel. It is never shown
            again.
          </p>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Close
              </Button>
            </DialogClose>
            <PendingSubmit label="Reset password" />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function UserStatusButton({
  userId,
  userName,
  isActive,
}: {
  userId: string;
  userName: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const toggle = () => {
    setError(null);
    startTransition(async () => {
      const result = await toggleUserActiveAction(userId, !isActive);

      if (!result.ok) {
        setError(result.message ?? "The account could not be updated.");
        return;
      }

      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <ConfirmDialog
        trigger={
          <Button
            variant={isActive ? "outline" : "accent"}
            disabled={isPending}
          >
            {isActive ? "Deactivate user" : "Activate user"}
          </Button>
        }
        title={isActive ? "Deactivate user?" : "Activate user?"}
        description={
          isActive
            ? `${userName} will be signed out and cannot sign in until reactivated. Their history is kept.`
            : `${userName} will be able to sign in again with their existing password.`
        }
        confirmLabel={isActive ? "Deactivate" : "Activate"}
        destructive={isActive}
        onConfirm={toggle}
      />
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
