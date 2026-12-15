import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { Panel } from "@/components/shared/panel";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import { formatDateTime } from "@/lib/format";
import type { CallHistoryItem } from "@/lib/services/calls/call-history";
import { cn } from "@/lib/utils";

const callStatusStyles = (status: string): { label: string; tone: StatusTone } => {
  switch (status) {
    case "COMPLETED":
      return { label: "Completed", tone: "success" };
    case "ANSWERED":
      return { label: "Answered", tone: "success" };
    case "NO_ANSWER":
      return { label: "No answer", tone: "neutral" };
    case "BUSY":
      return { label: "Busy", tone: "warning" };
    case "FAILED":
      return { label: "Failed", tone: "danger" };
    case "IN_PROGRESS":
      return { label: "In progress", tone: "info" };
    default:
      return { label: status.replaceAll("_", " "), tone: "neutral" };
  }
};

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const columns: DataTableColumn<CallHistoryItem>[] = [
  {
    key: "client",
    header: "Client",
    cell: (call) => (
      <Link
        href={`/call-history/${call.id}`}
        className="font-medium whitespace-nowrap text-foreground hover:underline"
      >
        {call.leadName ?? call.manualNumber ?? "Call"}
      </Link>
    ),
  },
  {
    key: "phone",
    header: "Phone",
    cell: (call) => (
      <span className="text-numeric whitespace-nowrap text-muted-foreground">
        {call.phone ?? call.manualNumber ?? "—"}
      </span>
    ),
  },
  {
    key: "agent",
    header: "Agent",
    cell: (call) => (
      <span className="whitespace-nowrap text-foreground/90">{call.agentName ?? "—"}</span>
    ),
  },
  {
    key: "status",
    header: "Status",
    cell: (call) => {
      const status = callStatusStyles(call.status);
      return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
    },
  },
  {
    key: "duration",
    header: "Duration",
    align: "right",
    cell: (call) => (
      <span className="text-numeric text-foreground/90">{formatDuration(call.durationSeconds)}</span>
    ),
  },
  {
    key: "occurredAt",
    header: "Date & time",
    align: "right",
    cell: (call) => (
      <span className="text-muted-foreground whitespace-nowrap">
        {formatDateTime(call.startedAt ?? call.createdAt)}
      </span>
    ),
  },
];

interface RecentCallsPanelProps {
  calls: CallHistoryItem[];
  className?: string;
}

export function RecentCallsPanel({ calls, className }: RecentCallsPanelProps) {
  return (
    <Panel
      title="Recent calls"
      description="Latest call activity in your scope"
      className={cn("flex flex-col", className)}
      bodyClassName="flex-1"
      action={
        <span className="text-[11px] text-muted-foreground">
          Showing {calls.length} calls
        </span>
      }
    >
      {calls.length === 0 ? (
        <p className="px-5 py-5 text-[13px] text-muted-foreground">
          No calls recorded yet. Calls placed from the dialer appear here.
        </p>
      ) : (
        <DataTable
          caption="Recent calls with agent, status, duration and time"
          columns={columns}
          data={calls}
          getRowKey={(call) => call.id}
        />
      )}
      <div className="border-t border-border/80 px-5 py-3">
        <Link
          href="/call-history"
          className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          View call history
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
    </Panel>
  );
}
