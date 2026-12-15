"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Loader2,
  Tag,
  UserRoundPlus,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { LeadPriorityBadge, LeadStatusBadge } from "@/components/leads/lead-badges";
import {
  bulkArchiveAction,
  bulkAssignAction,
  bulkPriorityAction,
  bulkStatusAction,
  bulkTagAction,
} from "@/lib/actions/leads";
import {
  LEAD_PRIORITIES,
  LEAD_PRIORITY_LABELS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
} from "@/lib/leads/constants";
import type { LeadPriority, LeadStatus } from "@/lib/generated/prisma/enums";
import { formatDate } from "@/lib/format";

export interface LeadTableRow {
  id: string;
  leadNumber: string;
  fullName: string;
  phone: string;
  email: string | null;
  companyName: string | null;
  businessName: string | null;
  status: LeadStatus;
  priority: LeadPriority;
  source: { id: string; name: string };
  assignedTo: { id: string; name: string } | null;
  assignedTeam: { id: string; name: string } | null;
  createdAt: Date;
  lastActivityAt: Date;
}

interface LeadsTableProps {
  rows: LeadTableRow[];
  sort: string;
  direction: "asc" | "desc";
  teams: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string; teamId?: string }>;
  tags: Array<{ id: string; name: string }>;
  canAssign: boolean;
  canEdit: boolean;
  canTag: boolean;
  canArchive: boolean;
}

type BulkMode = "assign" | "status" | "priority" | "tag" | "archive" | null;

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

export function LeadsTable({
  rows,
  sort,
  direction,
  teams,
  agents,
  tags,
  canAssign,
  canEdit,
  canTag,
  canArchive,
}: LeadsTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [mode, setMode] = React.useState<BulkMode>(null);
  const [status, setStatus] = React.useState<LeadStatus>("CONTACTED");
  const [priority, setPriority] = React.useState<LeadPriority>("HIGH");
  const [tagId, setTagId] = React.useState("");
  const [teamId, setTeamId] = React.useState("");
  const [agentId, setAgentId] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const selectedIds = React.useMemo(() => [...selected], [selected]);
  const allSelected = rows.length > 0 && selected.size === rows.length;
  const hasBulk = canAssign || canEdit || canTag || canArchive;

  const sortHref = (field: string) => {
    const params = new URLSearchParams(searchParams.toString());
    const nextDirection =
      sort === field && direction === "asc" ? "desc" : "asc";
    params.set("sort", field);
    params.set("direction", nextDirection);
    params.delete("page");
    return `${pathname}?${params.toString()}`;
  };

  const sortLink = (field: string, label: string) => (
    <Link href={sortHref(field)} className="inline-flex items-center gap-1 hover:text-foreground">
      {label}
      {sort === field ? (
        direction === "asc" ? (
          <ChevronUp aria-hidden="true" className="size-3" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-3" />
        )
      ) : null}
    </Link>
  );

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runBulk() {
    if (selectedIds.length === 0) return;
    setPending(true);
    setMessage(null);

    try {
      const result =
        mode === "assign"
          ? await bulkAssignAction(selectedIds, {
              assignedTeamId: teamId || undefined,
              assignedToId: agentId || undefined,
              reason: reason || undefined,
            })
          : mode === "status"
            ? await bulkStatusAction(selectedIds, status)
            : mode === "priority"
              ? await bulkPriorityAction(selectedIds, priority)
              : mode === "tag"
                ? await bulkTagAction(selectedIds, tagId)
                : await bulkArchiveAction(selectedIds);

      if (!result.ok) {
        setMessage(result.message ?? "The action failed.");
        return;
      }

      setMessage(result.message ?? "Updated.");
      setSelected(new Set());
      setMode(null);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const visibleAgents = teamId
    ? agents.filter((agent) => agent.teamId === teamId)
    : agents;

  return (
    <>
      {hasBulk ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border/80 bg-background/60 px-5 py-2.5">
          <p className="mr-1 text-xs text-muted-foreground">
            {selected.size > 0
              ? `${selected.size} selected`
              : "Select rows for bulk actions"}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selected.size === 0 || !canAssign}
            onClick={() => setMode("assign")}
          >
            <UserRoundPlus aria-hidden="true" />
            Assign
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selected.size === 0 || !canEdit}
            onClick={() => setMode("status")}
          >
            Change status
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selected.size === 0 || !canEdit}
            onClick={() => setMode("priority")}
          >
            Change priority
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selected.size === 0 || !canTag}
            onClick={() => {
              setMode("tag");
              setTagId(tags[0]?.id ?? "");
            }}
          >
            <Tag aria-hidden="true" />
            Add tag
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selected.size === 0 || !canArchive}
            onClick={() => setMode("archive")}
          >
            <Archive aria-hidden="true" />
            Archive
          </Button>
          {selected.size > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelected(new Set())}
            >
              <X aria-hidden="true" />
              Clear
            </Button>
          ) : null}
        </div>
      ) : null}

      {message ? (
        <p className="border-b border-border/80 px-5 py-2 text-xs text-muted-foreground" role="status">
          {message}
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <Table>
          <caption className="sr-only">Lead records</caption>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-9">
                <input
                  type="checkbox"
                  aria-label="Select all leads on this page"
                  checked={allSelected}
                  onChange={(event) =>
                    setSelected(
                      event.target.checked
                        ? new Set(rows.map((row) => row.id))
                        : new Set(),
                    )
                  }
                  className="size-3.5 accent-[var(--accent)]"
                />
              </TableHead>
              <TableHead className="min-w-[170px]">{sortLink("fullName", "Lead")}</TableHead>
              <TableHead className="min-w-[130px]">Phone</TableHead>
              <TableHead className="min-w-[140px]">Company</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>{sortLink("status", "Status")}</TableHead>
              <TableHead>{sortLink("priority", "Priority")}</TableHead>
              <TableHead className="min-w-[130px]">Assigned agent</TableHead>
              <TableHead className="min-w-[110px]">Team</TableHead>
              <TableHead>{sortLink("createdAt", "Created")}</TableHead>
              <TableHead>Last activity</TableHead>
              <TableHead className="w-16"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={12} className="h-32 text-center text-[13px] text-muted-foreground">
                  No leads match these filters.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id} data-state={selected.has(row.id) ? "selected" : undefined}>
                  <TableCell>
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.fullName}`}
                      checked={selected.has(row.id)}
                      onChange={() => toggle(row.id)}
                      className="size-3.5 accent-[var(--accent)]"
                    />
                  </TableCell>
                  <TableCell>
                    <Link href={`/leads/${row.id}`} className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-foreground hover:text-accent">
                        {row.fullName}
                      </span>
                      <span className="text-xs text-muted-foreground">{row.leadNumber}</span>
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{row.phone}</TableCell>
                  <TableCell className="max-w-[180px] truncate text-muted-foreground">
                    {row.companyName || row.businessName || "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{row.source.name}</TableCell>
                  <TableCell><LeadStatusBadge status={row.status} /></TableCell>
                  <TableCell><LeadPriorityBadge priority={row.priority} /></TableCell>
                  <TableCell className="text-muted-foreground">{row.assignedTo?.name ?? "Unassigned"}</TableCell>
                  <TableCell className="text-muted-foreground">{row.assignedTeam?.name ?? "—"}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(row.createdAt)}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(row.lastActivityAt)}</TableCell>
                  <TableCell>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/leads/${row.id}`}>Open</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={mode !== null} onOpenChange={(open) => !open && setMode(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {mode === "assign"
                ? "Assign selected leads"
                : mode === "status"
                  ? "Change status"
                  : mode === "priority"
                    ? "Change priority"
                    : mode === "tag"
                      ? "Add tag"
                      : "Archive selected leads"}
            </DialogTitle>
            <DialogDescription>
              This applies to {selectedIds.length} selected lead
              {selectedIds.length === 1 ? "" : "s"}. Every lead is checked against
              your access before the change.
            </DialogDescription>
          </DialogHeader>

          {mode === "assign" ? (
            <div className="space-y-3">
              <div>
                <label htmlFor="bulk-team" className="mb-1 block text-xs font-medium">Team</label>
                <select
                  id="bulk-team"
                  value={teamId}
                  onChange={(event) => {
                    setTeamId(event.target.value);
                    setAgentId("");
                  }}
                  className={selectClassName}
                >
                  <option value="">Keep or choose by agent</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>{team.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="bulk-agent" className="mb-1 block text-xs font-medium">Agent</label>
                <select
                  id="bulk-agent"
                  value={agentId}
                  onChange={(event) => {
                    setAgentId(event.target.value);
                    const agent = agents.find((item) => item.id === event.target.value);
                    if (agent?.teamId) setTeamId(agent.teamId);
                  }}
                  className={selectClassName}
                >
                  <option value="">Team queue</option>
                  {visibleAgents.map((agent) => (
                    <option key={agent.id} value={agent.id}>{agent.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="bulk-reason" className="mb-1 block text-xs font-medium">Reason (optional)</label>
                <input
                  id="bulk-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={300}
                  className={selectClassName}
                />
              </div>
            </div>
          ) : mode === "status" ? (
            <select value={status} onChange={(event) => setStatus(event.target.value as LeadStatus)} className={selectClassName}>
              {LEAD_STATUSES.map((item) => (
                <option key={item} value={item}>{LEAD_STATUS_LABELS[item]}</option>
              ))}
            </select>
          ) : mode === "priority" ? (
            <select value={priority} onChange={(event) => setPriority(event.target.value as LeadPriority)} className={selectClassName}>
              {LEAD_PRIORITIES.map((item) => (
                <option key={item} value={item}>{LEAD_PRIORITY_LABELS[item]}</option>
              ))}
            </select>
          ) : mode === "tag" ? (
            <select value={tagId} onChange={(event) => setTagId(event.target.value)} className={selectClassName}>
              {tags.length === 0 ? <option value="">No active tags</option> : null}
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>{tag.name}</option>
              ))}
            </select>
          ) : (
            <p className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
              Archived leads are hidden from lists. Their history is kept. This
              cannot be undone from the current interface.
            </p>
          )}

          {message ? <p className="text-xs text-destructive">{message}</p> : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMode(null)} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={mode === "archive" ? "destructive" : "accent"}
              onClick={() => void runBulk()}
              disabled={pending || selectedIds.length === 0 || (mode === "tag" && !tagId)}
            >
              {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
