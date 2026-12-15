"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import {
  addFollowUpNoteAction,
  cancelFollowUpAction,
  completeFollowUpAction,
  rescheduleFollowUpAction,
} from "@/lib/actions/followups";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const inputClassName =
  "h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type Mode = "none" | "reschedule" | "cancel" | "note";

export function FollowUpActions({
  followUpId,
  scheduledAtIso,
  canManage,
}: {
  followUpId: string;
  scheduledAtIso: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [when, setWhen] = useState(() => toLocalInputValue(new Date(scheduledAtIso)));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");

  if (!canManage) return <span className="text-xs text-muted-foreground">View only</span>;

  async function run(fn: () => Promise<{ ok: boolean; message?: string; data?: unknown }>) {
    setBusy(true);
    setError(null);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      setError(result.message ?? "Something went wrong.");
      return;
    }
    setMode("none");
    setReason("");
    setNote("");
    router.refresh();
  }

  return (
    <div className="min-w-[220px] space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(() => completeFollowUpAction({ followUpId, note: note || null }))
          }
        >
          Complete
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => setMode(mode === "reschedule" ? "none" : "reschedule")}
        >
          Reschedule
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => setMode(mode === "note" ? "none" : "note")}
        >
          Note
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => setMode(mode === "cancel" ? "none" : "cancel")}
        >
          Cancel
        </Button>
      </div>

      {mode === "reschedule" ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() =>
              rescheduleFollowUpAction({
                followUpId,
                scheduledAt: new Date(when).toISOString(),
                reason,
              }),
            );
          }}
        >
          <input
            type="datetime-local"
            required
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className={cn(inputClassName, "w-full")}
            aria-label="New follow-up date and time"
          />
          <input
            required
            minLength={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for rescheduling (required)"
            className={cn(inputClassName, "w-full")}
            aria-label="Reason for rescheduling"
          />
          <Button type="submit" size="sm" disabled={busy}>
            Save new time
          </Button>
        </form>
      ) : null}

      {mode === "cancel" ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => cancelFollowUpAction({ followUpId, reason }));
          }}
        >
          <input
            required
            minLength={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Cancellation reason (required)"
            className={cn(inputClassName, "w-full")}
            aria-label="Cancellation reason"
          />
          <Button type="submit" size="sm" variant="destructive" disabled={busy}>
            Cancel follow-up
          </Button>
        </form>
      ) : null}

      {mode === "note" ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => addFollowUpNoteAction({ followUpId, note }));
          }}
        >
          <input
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note"
            className={cn(inputClassName, "w-full")}
            aria-label="Follow-up note"
          />
          <Button type="submit" size="sm" disabled={busy}>
            Add note
          </Button>
        </form>
      ) : null}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
