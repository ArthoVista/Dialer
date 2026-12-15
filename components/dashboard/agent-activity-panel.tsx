import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Panel } from "@/components/shared/panel";
import { UserAvatar } from "@/components/shared/user-avatar";
import { cn } from "@/lib/utils";

export interface AgentActivityRow {
  agentId: string;
  agentName: string;
  callsToday: number;
  completedToday: number;
  followUpsCompletedToday: number;
}

interface AgentActivityPanelProps {
  agents: AgentActivityRow[];
  totalCallsToday: number;
  className?: string;
}

export function AgentActivityPanel({
  agents,
  totalCallsToday,
  className,
}: AgentActivityPanelProps) {
  return (
    <Panel
      title="Agent activity today"
      description="Calls and follow-ups completed today, in your scope"
      className={cn("flex flex-col", className)}
      bodyClassName="flex-1 divide-y divide-border/80"
      action={
        <span className="text-[11px] text-muted-foreground">
          {totalCallsToday} calls today
        </span>
      }
    >
      {agents.length === 0 ? (
        <p className="px-5 py-5 text-[13px] text-muted-foreground">
          No agent call activity recorded today.
        </p>
      ) : (
        agents.map((agent) => (
          <div
            key={agent.agentId}
            className="flex items-center justify-between gap-3 px-5 py-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <UserAvatar name={agent.agentName} size="sm" />
              <p className="truncate text-[13px] font-medium text-foreground">
                {agent.agentName}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3.5">
              <div className="text-right">
                <p className="text-numeric text-[13px] font-semibold text-foreground">
                  {agent.callsToday}
                </p>
                <p className="text-[10px] text-muted-foreground">calls</p>
              </div>
              <div className="text-right">
                <p className="text-numeric text-[13px] font-semibold text-foreground">
                  {agent.completedToday}
                </p>
                <p className="text-[10px] text-muted-foreground">completed</p>
              </div>
              <div className="hidden text-right sm:block">
                <p className="text-numeric text-[13px] font-semibold text-foreground">
                  {agent.followUpsCompletedToday}
                </p>
                <p className="text-[10px] text-muted-foreground">follow-ups</p>
              </div>
            </div>
          </div>
        ))
      )}
      <div className="border-t border-border/80 px-5 py-3">
        <Link
          href="/reports"
          className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          View agent performance
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
    </Panel>
  );
}
