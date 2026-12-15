import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, ShieldCheck, UserRound } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { RoleBadge } from "@/components/users/role-badge";
import {
  ChangePasswordForm,
  ProfileDetailsForm,
} from "@/app/(app)/profile/profile-forms";
import { canAny } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/roles";
import { STATUS_LABELS, type AgentStatusValue } from "@/lib/presence/transitions";

export const metadata: Metadata = {
  title: "My Profile",
};

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[13px] text-foreground">
        {children}
      </dd>
    </div>
  );
}

export default async function ProfilePage() {
  const actor = await requireUser();

  const user = await db.user.findUnique({
    where: { id: actor.id },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      isActive: true,
      createdAt: true,
      lastLoginAt: true,
      teamMembership: {
        select: { team: { select: { id: true, name: true, isActive: true } } },
      },
      managedTeams: {
        select: { id: true, name: true, isActive: true },
      },
      presence: {
        select: { status: true, statusChangedAt: true, lastHeartbeatAt: true },
      },
    },
  });

  if (!user) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Profile"
        description="Your account details, team and password."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Panel
            title="Personal details"
            description="This information appears in team and audit views."
          >
            <ProfileDetailsForm
              defaultValues={{
                name: user.name,
                phone: user.phone,
                email: user.email,
              }}
            />
          </Panel>

          <div id="change-password" className="scroll-mt-24">
            <Panel
              title="Change password"
              description="Confirm your current password before choosing a new one."
            >
              <ChangePasswordForm />
            </Panel>
          </div>
        </div>

        <div className="space-y-6">
          <Panel title="Account">
            <div className="px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-[#e8eef7] text-sm font-semibold text-[#1d3a61]">
                  {user.name
                    .split(" ")
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-foreground">
                    {user.name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {user.email}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <RoleBadge role={user.role} />
                <StatusBadge tone={user.isActive ? "success" : "neutral"}>
                  {user.isActive ? "Active" : "Inactive"}
                </StatusBadge>
              </div>

              <dl className="mt-3 divide-y divide-border/70 border-t border-border/70">
                <DetailRow label="Role">{ROLE_LABELS[user.role]}</DetailRow>
                <DetailRow label="Phone">{user.phone}</DetailRow>
                <DetailRow label="Team">
                  {user.teamMembership ? (
                    canAny(user.role, [
                      "teams.viewAll",
                      "teams.manageAssigned",
                    ]) ? (
                      <Link
                        href={`/team/${user.teamMembership.team.id}`}
                        className="hover:text-accent hover:underline"
                      >
                        {user.teamMembership.team.name}
                      </Link>
                    ) : (
                      user.teamMembership.team.name
                    )
                  ) : (
                    "Unassigned"
                  )}
                </DetailRow>
                <DetailRow label="Availability">
                  {user.presence
                    ? STATUS_LABELS[user.presence.status as AgentStatusValue]
                    : "Offline"}
                </DetailRow>
                <DetailRow label="Last login">
                  {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}
                </DetailRow>
                <DetailRow label="Member since">
                  {formatDate(user.createdAt)}
                </DetailRow>
              </dl>
            </div>
          </Panel>

          {user.managedTeams.length > 0 ? (
            <Panel title="Teams you manage">
              <ul className="divide-y divide-border/70 px-5">
                {user.managedTeams.map((team) => (
                  <li
                    key={team.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <Link
                      href={`/team/${team.id}`}
                      className="truncate text-[13px] font-medium text-foreground hover:text-accent"
                    >
                      {team.name}
                    </Link>
                    <StatusBadge tone={team.isActive ? "success" : "neutral"}>
                      {team.isActive ? "Active" : "Inactive"}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <div className="rounded-xl border border-border bg-surface p-4 shadow-panel">
            <div className="flex items-start gap-3">
              <ShieldCheck
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <div className="text-[12px] leading-5 text-muted-foreground">
                <p className="font-medium text-foreground">Your access</p>
                <p className="mt-1">
                  {ROLE_LABELS[user.role]} permissions are applied on the server
                  for every page and action.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-[11px] text-muted-foreground">
            <div className="rounded-lg border border-border bg-surface p-3">
              <UserRound aria-hidden="true" className="size-4" />
              <p className="mt-2 leading-4">One primary team per agent</p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <CalendarDays aria-hidden="true" className="size-4" />
              <p className="mt-2 leading-4">Sessions last up to 7 days</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
