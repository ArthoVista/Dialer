"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock } from "lucide-react";

import { Panel } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addFollowUpNoteAction,
  completeFollowUpAction,
  rescheduleFollowUpAction,
} from "@/lib/actions/followups";
import { formatDateTime } from "@/lib/format";
import type { FollowUpListItem } from "@/lib/services/followups/followups";

export interface FollowUpPanelData {
  dueToday: number;
  upcoming: number;
  overdue: number;
  completedToday: number;
  items: FollowUpListItem[];
  callingEnabled: boolean;
}

/**
 * Agent follow-up panel for the dialer. A due callback becomes visible —
 * it never starts a call. Manual calling stays behind the existing gate.
 */
export function FollowUpPanel({ data }: { data: FollowUpPanelData }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [when, setWhen] = useState("");
  const [reason, setReason] = useState("");
  const [noteId, setNoteId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function act(id: string, fn: () => Promise<{ ok: boolean; message?: string }>) {
    setBusyId(id);
    setError(null);
    const result = await fn();
    setBusyId(null);
    if (!result.ok) {
      setError(result.message ?? "Something went wrong.");
      return;
    }
    setRescheduleId(null);
    setNoteId(null);
    setReason("");
    setNote("");
    router.refresh();
  }

  return (
    <Panel
      title="Your follow-ups"
      description="Due callbacks appear here. Nothing is dialed automatically when a follow-up becomes due."
      action={
        <Link href="/follow-ups" className="text-[13px] font-medium text-accent hover:underline">
          Open follow-up queue
        </Link>
      }
    >
      <div className="grid grid-cols-2 gap-3 border-b border-border/80 px-5 py-4 lg:grid-cols-4">
        {[
          { label: "Due today", value: data.dueToday },
          { label: "Upcoming", value: data.upcoming },
          { label: "Overdue", value: data.overdue },
          { label: "Completed today", value: data.completedToday },
        ].map((c) => (
          <div key={c.label} className="rounded-lg border border-border/80 bg-muted/30 px-3 py-2">
            <p className="text-[11px] text-muted-foreground">{c.label}</p>
            <p className="mt-0.5 text-lg font-semibold text-foreground">{c.value}</p>
          </div>
        ))}
      </div>

      {error ? <p className="px-5 pt-3 text-[13px] text-destructive">{error}</p> : null}

      {data.items.length === 0 ? (
        <p className="flex items-center gap-2 px-5 py-5 text-[13px] text-muted-foreground">
          <CalendarClock aria-hidden="true" className="size-4" />
          No follow-ups due. Scheduled callbacks from dispositions appear here.
        </p>
      ) : (
        <ul className="divide-y divide-border/80">
          {data.items.map((item) => (
            <li key={item.id} className="px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/leads/${item.leadId}`} className="text-[13px] font-medium text-foreground hover:underline">
                  {item.leadName}
                </Link>
                <span className="text-xs text-muted-foreground">{item.phone}</span>
                {item.derivedStatus === "OVERDUE" ? (
                  <Badge variant="destructive">Overdue</Badge>
                ) : item.derivedStatus === "PENDING" ? (
                  <Badge variant="warning">Pending</Badge>
                ) : null}
                <span className="text-xs text-muted-foreground">
                  {item.type.replaceAll("_", " ").toLowerCase()} · {formatDateTime(item.scheduledAt)}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/leads/${item.leadId}`}>Open lead</Link>
                </Button>
                {data.callingEnabled ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/dialer?leadId=${item.leadId}`}>Call in dialer</Link>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() => act(item.id, () => completeFollowUpAction({ followUpId: item.id }))}
                >
                  Mark complete
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setRescheduleId(rescheduleId === item.id ? null : item.id);
                    setNoteId(null);
                  }}
                >
                  Reschedule
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setNoteId(noteId === item.id ? null : item.id);
                    setRescheduleId(null);
                  }}
                >
                  Add note
                </Button>
              </div>

              {rescheduleId === item.id ? (
                <form
                  className="mt-2 flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    act(item.id, () =>
                      rescheduleFollowUpAction({
                        followUpId: item.id,
                        scheduledAt: new Date(when).toISOString(),
                        reason,
                      }),
                    );
                  }}
                >
                  <label className="text-xs text-muted-foreground">
                    New time
                    <Input type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1" aria-label="New follow-up time" />
                  </label>
                  <label className="text-xs text-muted-foreground">
                    Reason (required)
                    <Input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1" aria-label="Reschedule reason" />
                  </label>
                  <Button type="submit" size="sm" disabled={busyId === item.id}>Save</Button>
                </form>
              ) : null}

              {noteId === item.id ? (
                <form
                  className="mt-2 flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    act(item.id, () => addFollowUpNoteAction({ followUpId: item.id, note }));
                  }}
                >
                  <label className="text-xs text-muted-foreground">
                    Note
                    <Input required value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-64" aria-label="Follow-up note" />
                  </label>
                  <Button type="submit" size="sm" disabled={busyId === item.id}>Add note</Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
