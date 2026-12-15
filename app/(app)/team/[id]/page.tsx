import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";

import {
  AddAgentDialog,
  EditTeamDialog,
  RemoveAgentButton,
  TeamStatusButton,
} from "@/app/(app)/team/[id]/team-actions";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { can, canAny } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  getTeamDetail,
  listAssignableAgents,
  listManagerOptions,
} from "@/lib/services/teams";

export const metadata: Metadata = {
  title: "Team details",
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
      <p className="mt-2 truncate text-xl leading-7 font-semibold tracking-[-0.02em] text-foreground">
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

export default async function TeamDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (!canAny(actor.role, ["teams.viewAll", "teams.manageAssigned"])) {
    redirect("/dashboard");
  }

  const { id } = await params;
  const query = await searchParams;

  let team;

  try {
    team = await getTeamDetail(actor, id);
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
    ) {
      notFound();
    }

    throw error;
  }

  const canManageAll = can(actor.role, "teams.manageAll");
  const canManageTeam = canManageAll || team.manager?.id === actor.id;
  const managers = canManageAll ? await listManagerOptions(actor) : [];

  let availableAgents: Array<{ id: string; name: string; email: string }> = [];

  if (canManageTeam && team.isActive) {
    try {
      availableAgents = await listAssignableAgents(actor, team.id);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      availableAgents = [];
    }
  }

  const activeMembers = team.members.filter((member) => member.isActive);
  const inactiveMembers = team.members.filter((member) => !member.isActive);

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/team">
            <ArrowLeft aria-hidden="true" />
            All teams
          </Link>
        </Button>
        <PageHeader
          title={team.name}
          description={team.description || "No description"}
          actions={
            canManageTeam ? (
              <>
                <EditTeamDialog
                  teamId={team.id}
                  defaultValues={{
                    name: team.name,
                    description: team.description,
                    managerId: team.manager?.id ?? null,
                  }}
                  canManageAll={canManageAll}
                  managers={managers}
                />
                {canManageAll ? (
                  <TeamStatusButton
                    teamId={team.id}
                    teamName={team.name}
                    isActive={team.isActive}
                  />
                ) : null}
              </>
            ) : null
          }
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusBadge tone={team.isActive ? "success" : "neutral"}>
            {team.isActive ? "Active team" : "Inactive team"}
          </StatusBadge>
          <StatusBadge tone="info" showDot={false}>
            {team.memberCount} {team.memberCount === 1 ? "agent" : "agents"}
          </StatusBadge>
        </div>
      </div>

      {query.created === "1" ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-success/20 bg-success/10 px-4 py-2.5 text-[13px] text-success"
        >
          <CheckCircle2 aria-hidden="true" className="size-4" />
          Team created. Add agents when you are ready.
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon={UserRound}
          label="Manager"
          value={team.manager?.name ?? "Unassigned"}
          hint={team.manager?.email ?? "Assign a manager"}
        />
        <SummaryCard
          icon={Users}
          label="Active agents"
          value={activeMembers.length}
          hint="Can sign in and work"
        />
        <SummaryCard
          icon={ShieldCheck}
          label="Inactive agents"
          value={inactiveMembers.length}
          hint="Accounts deactivated"
        />
        <SummaryCard
          icon={CalendarDays}
          label="Created"
          value={formatDate(team.createdAt)}
          hint={`Updated ${formatDate(team.updatedAt)}`}
        />
      </div>

      <Panel
        title="Team members"
        description={
          team.isActive
            ? "Agents assigned to this team."
            : "This team is inactive. Activate it before adding agents."
        }
        action={
          canManageTeam && team.isActive ? (
            <AddAgentDialog teamId={team.id} agents={availableAgents} />
          ) : null
        }
      >
        <Table>
          <caption className="sr-only">Members of {team.name}</caption>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Agent</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last login</TableHead>
              <TableHead>Joined</TableHead>
              {canManageTeam ? (
                <TableHead className="w-12">
                  <span className="sr-only">Remove</span>
                </TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {team.members.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={canManageTeam ? 6 : 5}
                  className="h-28 text-center text-muted-foreground"
                >
                  No agents in this team yet.
                </TableCell>
              </TableRow>
            ) : (
              team.members.map((member) => (
                <TableRow key={member.membershipId}>
                  <TableCell>
                    <div className="flex min-w-0 flex-col">
                      <Link
                        href={`/team/users/${member.userId}`}
                        className="truncate font-medium text-foreground hover:text-accent"
                      >
                        {member.name}
                      </Link>
                      <span className="truncate text-xs text-muted-foreground">
                        {member.email}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {member.phone}
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={member.isActive ? "success" : "neutral"}>
                      {member.isActive ? "Active" : "Inactive"}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {member.lastLoginAt
                      ? formatDateTime(member.lastLoginAt)
                      : "Never"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(member.joinedAt)}
                  </TableCell>
                  {canManageTeam ? (
                    <TableCell className="text-right">
                      <RemoveAgentButton
                        teamId={team.id}
                        userId={member.userId}
                        userName={member.name}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Panel>

      <Panel title="Assignment rules">
        <ul className="space-y-2 px-5 py-4 text-[13px] leading-6 text-muted-foreground">
          <li>An agent belongs to one primary team in this stage.</li>
          <li>Only active agents without a team appear in the add list.</li>
          <li>
            Removing an agent from a team does not deactivate their account.
          </li>
          <li>
            Deactivating a team keeps its members but blocks new assignments.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
