"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, UserPlus, X } from "lucide-react";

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
import {
  addTeamMemberAction,
  removeTeamMemberAction,
  toggleTeamActiveAction,
  updateTeamAction,
} from "@/lib/actions/teams";
import { initialActionState, type ActionState } from "@/lib/actions/types";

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

export function EditTeamDialog({
  teamId,
  defaultValues,
  canManageAll,
  managers,
}: {
  teamId: string;
  defaultValues: {
    name: string;
    description: string | null;
    managerId: string | null;
  };
  canManageAll: boolean;
  managers: Array<{ id: string; name: string; email: string }>;
}) {
  const [open, setOpen] = React.useState(false);
  const [state, formAction] = useActionState(updateTeamAction, initialActionState);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Pencil aria-hidden="true" />
          Edit team
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit team</DialogTitle>
          <DialogDescription>
            {canManageAll
              ? "Change the team details or reassign the manager."
              : "Update your team name and description."}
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
        {state.status === "success" && state.message ? (
          <div
            role="status"
            className="rounded-lg border border-success/20 bg-success/10 px-3 py-2 text-[13px] text-success"
          >
            {state.message}
          </div>
        ) : null}

        <form action={formAction} className="space-y-4" noValidate>
          <input type="hidden" name="teamId" value={teamId} />

          <div>
            <label
              htmlFor="edit-team-name"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Team name
            </label>
            <Input
              id="edit-team-name"
              name="name"
              defaultValue={defaultValues.name}
              required
              aria-invalid={Boolean(state.fieldErrors?.name)}
            />
            <FieldError message={state.fieldErrors?.name} />
          </div>

          <div>
            <label
              htmlFor="edit-team-description"
              className="mb-1.5 block text-[13px] font-medium text-foreground"
            >
              Description
            </label>
            <textarea
              id="edit-team-description"
              name="description"
              defaultValue={defaultValues.description ?? ""}
              className={textareaClassName}
              aria-invalid={Boolean(state.fieldErrors?.description)}
            />
            <FieldError message={state.fieldErrors?.description} />
          </div>

          {canManageAll ? (
            <div>
              <label
                htmlFor="edit-team-manager"
                className="mb-1.5 block text-[13px] font-medium text-foreground"
              >
                Manager
              </label>
              <select
                id="edit-team-manager"
                name="managerId"
                defaultValue={defaultValues.managerId ?? ""}
                className={selectClassName}
              >
                <option value="">Unassigned</option>
                {managers.map((manager) => (
                  <option key={manager.id} value={manager.id}>
                    {manager.name} — {manager.email}
                  </option>
                ))}
              </select>
              <FieldError message={state.fieldErrors?.managerId} />
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Close
              </Button>
            </DialogClose>
            <PendingSubmit label="Save changes" />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddAgentDialog({
  teamId,
  agents,
}: {
  teamId: string;
  agents: Array<{ id: string; name: string; email: string }>;
}) {
  const [open, setOpen] = React.useState(false);
  const router = useRouter();
  const [state, formAction] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await addTeamMemberAction(previous, formData);

      if (result.status === "success") {
        setOpen(false);
        router.refresh();
      }

      return result;
    },
    initialActionState,
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="accent" size="sm">
          <UserPlus aria-hidden="true" />
          Add agent
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add agent to team</DialogTitle>
          <DialogDescription>
            Only active agents without a team are listed. An agent belongs to one
            team in this stage.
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

        {agents.length === 0 ? (
          <p className="rounded-lg border border-border bg-background px-4 py-3 text-[13px] text-muted-foreground">
            No unassigned active agents are available.
          </p>
        ) : (
          <form action={formAction} className="space-y-4" noValidate>
            <input type="hidden" name="teamId" value={teamId} />
            <div>
              <label
                htmlFor="add-agent-select"
                className="mb-1.5 block text-[13px] font-medium text-foreground"
              >
                Agent
              </label>
              <select
                id="add-agent-select"
                name="userId"
                className={selectClassName}
                required
                defaultValue=""
              >
                <option value="" disabled>
                  Choose an agent
                </option>
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name} — {agent.email}
                  </option>
                ))}
              </select>
              <FieldError message={state.fieldErrors?.userId} />
            </div>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </DialogClose>
              <PendingSubmit label="Add agent" />
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function RemoveAgentButton({
  teamId,
  userId,
  userName,
}: {
  teamId: string;
  userId: string;
  userName: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const remove = () => {
    setError(null);
    startTransition(async () => {
      const result = await removeTeamMemberAction(teamId, userId);

      if (!result.ok) {
        setError(result.message ?? "The agent could not be removed.");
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
            variant="ghost"
            size="icon-sm"
            disabled={isPending}
            aria-label={`Remove ${userName} from team`}
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        }
        title="Remove agent from team?"
        description={`${userName} will leave this team and become available for another team.`}
        confirmLabel="Remove"
        destructive
        onConfirm={remove}
      />
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TeamStatusButton({
  teamId,
  teamName,
  isActive,
}: {
  teamId: string;
  teamName: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const toggle = () => {
    setError(null);
    startTransition(async () => {
      const result = await toggleTeamActiveAction(teamId, !isActive);

      if (!result.ok) {
        setError(result.message ?? "The team could not be updated.");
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
            {isActive ? "Deactivate team" : "Activate team"}
          </Button>
        }
        title={isActive ? "Deactivate team?" : "Activate team?"}
        description={
          isActive
            ? `${teamName} becomes inactive. Existing members stay assigned, but new agents cannot be added.`
            : `${teamName} becomes active and agents can be added.`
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
