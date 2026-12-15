"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Archive, CalendarClock, Loader2, StickyNote, Tag, UserRoundPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  addNoteAction,
  archiveLeadAction,
  assignLeadAction,
  changePriorityAction,
  changeStatusAction,
  followUpAction,
  tagLeadAction,
} from "@/lib/actions/leads";
import {
  LEAD_PRIORITIES,
  LEAD_PRIORITY_LABELS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
} from "@/lib/leads/constants";
import type { LeadPriority, LeadStatus } from "@/lib/generated/prisma/enums";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

interface LeadActionsProps {
  leadId: string;
  status: LeadStatus;
  priority: LeadPriority;
  nextFollowUpAt: Date | null;
  canEdit: boolean;
  canAssign: boolean;
  canArchive: boolean;
  canTag: boolean;
  tags: Array<{ id: string; name: string }>;
  selectedTagIds: string[];
  teams: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string; email: string; teamId: string }>;
  currentTeamId: string | null;
  currentAgentId: string | null;
}

export function LeadActions({
  leadId,
  status,
  priority,
  nextFollowUpAt,
  canEdit,
  canAssign,
  canArchive,
  canTag,
  tags,
  selectedTagIds,
  teams,
  agents,
  currentTeamId,
  currentAgentId,
}: LeadActionsProps) {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [assignOpen, setAssignOpen] = React.useState(false);
  const [archiveOpen, setArchiveOpen] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [followUp, setFollowUp] = React.useState(
    nextFollowUpAt ? new Date(nextFollowUpAt).toISOString().slice(0, 16) : "",
  );
  const [teamId, setTeamId] = React.useState(currentTeamId ?? "");
  const [agentId, setAgentId] = React.useState(currentAgentId ?? "");
  const [reason, setReason] = React.useState("");
  const [tagId, setTagId] = React.useState(tags[0]?.id ?? "");

  const visibleAgents = teamId ? agents.filter((agent) => agent.teamId === teamId) : agents;

  function notify(result: { ok: boolean; message?: string }, success: string) {
    if (result.ok) {
      setMessage(result.message ?? success);
      setError(null);
      router.refresh();
    } else {
      setError(result.message ?? "The action failed.");
      setMessage(null);
    }
  }

  async function runStatus(value: string) {
    if (!value || !canEdit) return;
    setPending("status");
    try {
      notify(await changeStatusAction(leadId, value), "Status updated.");
    } finally {
      setPending(null);
    }
  }

  async function runPriority(value: string) {
    if (!value || !canEdit) return;
    setPending("priority");
    try {
      notify(await changePriorityAction(leadId, value), "Priority updated.");
    } finally {
      setPending(null);
    }
  }

  async function runAssign() {
    setPending("assign");
    try {
      const result = await assignLeadAction(leadId, {
        assignedTeamId: teamId || undefined,
        assignedToId: agentId || undefined,
        reason: reason || undefined,
      });
      notify(result, "Assignment updated.");
      if (result.ok) setAssignOpen(false);
    } finally {
      setPending(null);
    }
  }

  async function runNote() {
    if (!note.trim()) return;
    setPending("note");
    try {
      const result = await addNoteAction(leadId, note);
      notify(result, "Note added.");
      if (result.ok) setNote("");
    } finally {
      setPending(null);
    }
  }

  async function runFollowUp() {
    setPending("followup");
    try {
      const result = await followUpAction(leadId, followUp);
      notify(result, "Follow-up updated.");
    } finally {
      setPending(null);
    }
  }

  async function runTag(tag: string, action: "add" | "remove") {
    setPending(`tag-${tag}`);
    try {
      notify(await tagLeadAction(leadId, tag, action), "Tag updated.");
    } finally {
      setPending(null);
    }
  }

  async function runArchive() {
    setPending("archive");
    try {
      const result = await archiveLeadAction(leadId);
      notify(result, "Lead archived.");
      if (result.ok) {
        setArchiveOpen(false);
        router.push("/leads");
      }
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4 px-5 py-4">
      {message ? (
        <p role="status" className="rounded-md border border-success/20 bg-success/10 px-3 py-2 text-xs text-success">{message}</p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>
      ) : null}

      {canEdit ? (
        <>
          <div>
            <label htmlFor="detail-status" className="mb-1 block text-xs font-medium text-muted-foreground">Status</label>
            <select
              id="detail-status"
              value={status}
              onChange={(event) => void runStatus(event.target.value)}
              className={selectClassName}
              disabled={pending === "status"}
            >
              {LEAD_STATUSES.map((item) => <option key={item} value={item}>{LEAD_STATUS_LABELS[item]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="detail-priority" className="mb-1 block text-xs font-medium text-muted-foreground">Priority</label>
            <select
              id="detail-priority"
              value={priority}
              onChange={(event) => void runPriority(event.target.value)}
              className={selectClassName}
              disabled={pending === "priority"}
            >
              {LEAD_PRIORITIES.map((item) => <option key={item} value={item}>{LEAD_PRIORITY_LABELS[item]}</option>)}
            </select>
          </div>
        </>
      ) : null}

      {canAssign ? (
        <Button type="button" variant="outline" className="w-full justify-start" onClick={() => setAssignOpen(true)}>
          <UserRoundPlus aria-hidden="true" />Assign or reassign
        </Button>
      ) : null}

      {canEdit ? (
        <div>
          <label htmlFor="detail-follow-up" className="mb-1 block text-xs font-medium text-muted-foreground">Next follow-up</label>
          <div className="flex gap-2">
            <Input
              id="detail-follow-up"
              type="datetime-local"
              value={followUp}
              onChange={(event) => setFollowUp(event.target.value)}
            />
            <Button type="button" variant="outline" size="icon" aria-label="Save follow-up" onClick={() => void runFollowUp()} disabled={pending === "followup"}>
              {pending === "followup" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CalendarClock aria-hidden="true" />}
            </Button>
          </div>
          {followUp ? (
            <button type="button" onClick={() => { setFollowUp(""); void followUpAction(leadId, "").then((result) => notify(result, "Follow-up cleared.")); }} className="mt-1 text-[11px] text-muted-foreground hover:text-foreground">
              Clear follow-up
            </button>
          ) : null}
        </div>
      ) : null}

      {canTag ? (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Tags</p>
          <div className="flex flex-wrap gap-1.5">
            {tags.filter((tag) => selectedTagIds.includes(tag.id)).map((tag) => (
              <button
                key={tag.id}
                type="button"
                onClick={() => void runTag(tag.id, "remove")}
                disabled={pending === `tag-${tag.id}`}
                className="inline-flex items-center gap-1 rounded-md border border-accent/20 bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-accent/20"
                aria-label={`Remove tag ${tag.name}`}
              >
                <Tag aria-hidden="true" className="size-3" />
                {tag.name} ×
              </button>
            ))}
            {selectedTagIds.length === 0 ? <p className="text-xs text-muted-foreground">No tags yet.</p> : null}
          </div>
          {tags.some((tag) => !selectedTagIds.includes(tag.id)) ? (
            <div className="mt-2 flex gap-2">
              <select value={tagId} onChange={(event) => setTagId(event.target.value)} className={selectClassName}>
                {tags.filter((tag) => !selectedTagIds.includes(tag.id)).map((tag) => (
                  <option key={tag.id} value={tag.id}>{tag.name}</option>
                ))}
              </select>
              <Button type="button" variant="outline" size="sm" onClick={() => void runTag(tagId, "add")} disabled={!tagId || pending === `tag-${tagId}`}>
                Add
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {canEdit ? (
        <div>
          <label htmlFor="detail-note" className="mb-1 block text-xs font-medium text-muted-foreground">Add note</label>
          <textarea
            id="detail-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="What happened on this lead?"
            className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25"
          />
          <Button type="button" variant="outline" size="sm" className="mt-2 w-full" onClick={() => void runNote()} disabled={pending === "note" || note.trim().length < 2}>
            <StickyNote aria-hidden="true" />Add note
          </Button>
        </div>
      ) : null}

      {canArchive ? (
        <Button type="button" variant="outline" className="w-full justify-start text-destructive hover:text-destructive" onClick={() => setArchiveOpen(true)}>
          <Archive aria-hidden="true" />Archive lead
        </Button>
      ) : null}

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign lead</DialogTitle>
            <DialogDescription>Choose a team queue or an active agent. The previous assignment stays in history.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label htmlFor="assign-team" className="mb-1 block text-xs font-medium">Team</label>
              <select id="assign-team" value={teamId} onChange={(event) => { setTeamId(event.target.value); setAgentId(""); }} className={selectClassName}>
                <option value="">Unassigned</option>
                {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="assign-agent" className="mb-1 block text-xs font-medium">Agent</label>
              <select id="assign-agent" value={agentId} onChange={(event) => { setAgentId(event.target.value); const agent = agents.find((item) => item.id === event.target.value); if (agent?.teamId) setTeamId(agent.teamId); }} className={selectClassName}>
                <option value="">Team queue</option>
                {visibleAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.email}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="assign-reason" className="mb-1 block text-xs font-medium">Reason (optional)</label>
              <Input id="assign-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAssignOpen(false)} disabled={pending === "assign"}>Cancel</Button>
            <Button type="button" variant="accent" onClick={() => void runAssign()} disabled={pending === "assign"}>
              {pending === "assign" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Save assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive this lead?</DialogTitle>
            <DialogDescription>The lead disappears from lists and becomes read-only. Its assignee, notes and history are preserved.</DialogDescription>
          </DialogHeader>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setArchiveOpen(false)} disabled={pending === "archive"}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={() => void runArchive()} disabled={pending === "archive"}>
              {pending === "archive" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
