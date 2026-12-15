"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { createFollowUpAction } from "@/lib/actions/followups";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const inputClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

export function CreateFollowUpForm({
  leadId,
  leads,
}: {
  leadId?: string;
  leads: Array<{ id: string; fullName: string; leadNumber: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(Boolean(leadId));
  const [selectedLead, setSelectedLead] = useState(leadId ?? leads[0]?.id ?? "");
  const [when, setWhen] = useState("");
  const [type, setType] = useState("SALES_FOLLOW_UP");
  const [priority, setPriority] = useState("MEDIUM");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        New follow-up
      </Button>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await createFollowUpAction({
      leadId: selectedLead,
      scheduledAt: new Date(when).toISOString(),
      type: type as never,
      priority: priority as never,
      notes: notes || null,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message ?? "Could not create the follow-up.");
      return;
    }
    setOpen(Boolean(leadId));
    router.refresh();
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-2 rounded-lg border border-border bg-muted/40 p-3 sm:grid-cols-2"
    >
      <label className="space-y-1 text-xs text-muted-foreground">
        Lead
        <select
          required
          value={selectedLead}
          onChange={(e) => setSelectedLead(e.target.value)}
          className={cn(inputClassName)}
          aria-label="Lead"
        >
          {leads.length === 0 ? <option value="">No visible leads</option> : null}
          {leads.map((lead) => (
            <option key={lead.id} value={lead.id}>
              {lead.fullName} ({lead.leadNumber})
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-xs text-muted-foreground">
        Date and time
        <input
          required
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className={cn(inputClassName)}
          aria-label="Follow-up date and time"
        />
      </label>
      <label className="space-y-1 text-xs text-muted-foreground">
        Type
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className={cn(inputClassName)}
          aria-label="Follow-up type"
        >
          <option value="SCHEDULED_CALLBACK">Scheduled callback</option>
          <option value="SALES_FOLLOW_UP">General sales follow-up</option>
          <option value="INTERESTED_LEAD">Interested lead</option>
          <option value="DOCUMENT_COLLECTION">Document collection</option>
          <option value="MEETING_FOLLOW_UP">Meeting follow-up</option>
          <option value="OTHER">Other</option>
        </select>
      </label>
      <label className="space-y-1 text-xs text-muted-foreground">
        Priority
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          className={cn(inputClassName)}
          aria-label="Priority"
        >
          <option value="LOW">Low</option>
          <option value="MEDIUM">Medium</option>
          <option value="HIGH">High</option>
          <option value="URGENT">Urgent</option>
        </select>
      </label>
      <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2">
        Notes (optional)
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className={cn(inputClassName)}
          aria-label="Notes"
        />
      </label>
      <div className="flex items-center gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={busy || !selectedLead}>
          Create follow-up
        </Button>
        {!leadId ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
        ) : null}
        {error ? <span className="text-xs text-destructive">{error}</span> : null}
      </div>
    </form>
  );
}
