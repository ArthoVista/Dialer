import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowUpRight,
  ShieldCheck,
  UserCheck,
  UserRound,
  Users,
} from "lucide-react";

import { CreateTeamDialog } from "@/app/(app)/team/create-team-dialog";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { can, canAny } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { listManagerOptions, listTeams } from "@/lib/services/teams";

export const metadata: Metadata = {
  title: "Team Management",
};

function SummaryCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  hint: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-panel">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="size-4 text-muted-foreground/70" />
      </div>
      <p className="mt-2 text-2xl leading-7 font-semibold tracking-[-0.02em] text-foreground">
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

export default async function TeamPage() {
  const actor = await requireUser();

  if (!canAny(actor.role, ["teams.viewAll", "teams.manageAssigned"])) {
    redirect("/dashboard");
  }

  const canManageAll = can(actor.role, "teams.manageAll");
  const [teams, managers] = await Promise.all([
    listTeams(actor),
    canManageAll ? listManagerOptions(actor) : Promise.resolve([]),
  ]);

  const activeTeams = teams.filter((team) => team.isActive).length;
  const agentCount = teams.reduce((total, team) => total + team.memberCount, 0);
  const unassigned = teams.filter((team) => !team.manager).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team Management"
        description={
          canManageAll
            ? "Teams, managers and agent assignments across the workspace."
            : "Your team, its members and agent assignments."
        }
        actions={
          canManageAll ? <CreateTeamDialog managers={managers} /> : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon={Users}
          label="Teams"
          value={teams.length}
          hint="Visible to you"
        />
        <SummaryCard
          icon={ShieldCheck}
          label="Active teams"
          value={activeTeams}
          hint="Open for assignments"
        />
        <SummaryCard
          icon={UserRound}
          label="Agents placed"
          value={agentCount}
          hint="Across listed teams"
        />
        <SummaryCard
          icon={UserCheck}
          label="Without manager"
          value={unassigned}
          hint="Need a manager"
        />
      </div>

      {teams.length === 0 ? (
        <Panel title="Teams">
          <EmptyState
            icon={Users}
            title="No teams yet"
            description="Create a team, assign a manager, then add agents. Only admins can create teams."
            action={
              canManageAll ? (
                <CreateTeamDialog managers={managers} />
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((team) => (
            <section
              key={team.id}
              className="flex flex-col rounded-xl border border-border bg-surface p-5 shadow-panel transition-colors hover:border-accent/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    href={`/team/${team.id}`}
                    className="truncate text-[15px] font-semibold text-foreground hover:text-accent"
                  >
                    {team.name}
                  </Link>
                  <p className="mt-1 line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">
                    {team.description || "No description"}
                  </p>
                </div>
                <StatusBadge tone={team.isActive ? "success" : "neutral"}>
                  {team.isActive ? "Active" : "Inactive"}
                </StatusBadge>
              </div>

              <dl className="mt-4 space-y-2 border-t border-border/70 pt-4 text-[13px]">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Manager</dt>
                  <dd className="truncate font-medium text-foreground">
                    {team.manager?.name ?? "Unassigned"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Agents</dt>
                  <dd className="font-medium text-foreground">
                    {team.memberCount}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Created</dt>
                  <dd className="text-foreground">{formatDate(team.createdAt)}</dd>
                </div>
              </dl>

              <div className="mt-4 flex justify-end border-t border-border/70 pt-3">
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/team/${team.id}`}>
                    Open team
                    <ArrowUpRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
