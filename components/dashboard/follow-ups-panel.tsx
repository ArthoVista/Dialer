import Link from "next/link";
import { ArrowRight, Clock3 } from "lucide-react";

import { Panel } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import type { FollowUpListItem } from "@/lib/services/followups/followups";
import { cn } from "@/lib/utils";

interface FollowUpsPanelProps {
  followUps: FollowUpListItem[];
  overdueCount: number;
  className?: string;
}

const KIND_LABELS: Record<string, string> = {
  SCHEDULED_CALLBACK: "Callback",
  SALES_FOLLOW_UP: "Follow-up",
  INTERESTED_LEAD: "Interested",
  DOCUMENT_COLLECTION: "Documents",
  MEETING_FOLLOW_UP: "Meeting",
  OTHER: "Follow-up",
};

export function FollowUpsPanel({ followUps, overdueCount, className }: FollowUpsPanelProps) {
  return (
    <Panel
      title="Upcoming follow-ups"
      description="Next scheduled callbacks in your scope"
      className={cn("flex flex-col", className)}
      bodyClassName="flex flex-1 flex-col"
      action={
        overdueCount > 0 ? (
          <Badge variant="destructive">
            {overdueCount} overdue
          </Badge>
        ) : (
          <Badge variant="outline">None overdue</Badge>
        )
      }
    >
      {followUps.length === 0 ? (
        <p className="flex-1 px-5 py-5 text-[13px] text-muted-foreground">
          No upcoming follow-ups. Scheduled callbacks appear here.
        </p>
      ) : (
        <ul className="flex-1 divide-y divide-border/80">
          {followUps.map((followUp) => (
            <li key={followUp.id} className="flex items-center gap-3 px-5 py-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Clock3 aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <Link
                  href={`/leads/${followUp.leadId}`}
                  className="block truncate text-[13px] font-medium text-foreground hover:underline"
                >
                  {followUp.leadName}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {KIND_LABELS[followUp.type] ?? "Follow-up"} · {formatDateTime(followUp.scheduledAt)}
                </p>
              </div>
              <span className="text-[11px] text-muted-foreground">{followUp.priority}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-border/80 px-5 py-3">
        <Link href="/follow-ups" className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
          Open follow-up queue <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
    </Panel>
  );
}
