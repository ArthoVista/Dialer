"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, Plus } from "lucide-react";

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
import { createTeamAction } from "@/lib/actions/teams";
import { initialActionState } from "@/lib/actions/types";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

const textareaClassName =
  "min-h-20 w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground shadow-panel outline-none transition-colors placeholder:text-muted-foreground/80 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1.5 text-xs text-destructive" role="alert">
      {message}
    </p>
  );
}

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
        "Create team"
      )}
    </Button>
  );
}

export function CreateTeamDialog({
  managers,
}: {
  managers: Array<{ id: string; name: string; email: string }>;
}) {
  const [open, setOpen] = React.useState(false);
  const [state, formAction] = useActionState(
    createTeamAction,
    initialActionState,
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="accent">
          <Plus aria-hidden="true" />
          Create team
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Create team</DialogTitle>
          <DialogDescription>
            Teams group agents under one manager. Agents are added after the team
            exists.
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
              htmlFor="team-name"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Team name
            </label>
            <Input
              id="team-name"
              name="name"
              placeholder="Sales D"
              required
              aria-invalid={Boolean(state.fieldErrors?.name)}
            />
            <FieldError message={state.fieldErrors?.name} />
          </div>

          <div>
            <label
              htmlFor="team-description"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Description <span className="text-muted-foreground">(optional)</span>
            </label>
            <textarea
              id="team-description"
              name="description"
              className={textareaClassName}
              placeholder="What this team handles"
              aria-invalid={Boolean(state.fieldErrors?.description)}
            />
            <FieldError message={state.fieldErrors?.description} />
          </div>

          <div>
            <label
              htmlFor="team-manager"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Manager <span className="text-muted-foreground">(optional)</span>
            </label>
            <select
              id="team-manager"
              name="managerId"
              defaultValue=""
              className={selectClassName}
            >
              <option value="">Assign later</option>
              {managers.map((manager) => (
                <option key={manager.id} value={manager.id}>
                  {manager.name} — {manager.email}
                </option>
              ))}
            </select>
            <FieldError message={state.fieldErrors?.managerId} />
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
