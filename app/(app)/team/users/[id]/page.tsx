import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, UserRoundCog } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { RoleBadge } from "@/components/users/role-badge";
import {
  EditUserDialog,
  ResetPasswordDialog,
  UserStatusButton,
} from "@/app/(app)/team/users/user-detail-actions";
import {
  assignableRoles,
  canManageTarget,
} from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/format";
import { getUserDetail } from "@/lib/services/users";

export const metadata: Metadata = {
  title: "User details",
};

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:grid sm:grid-cols-[170px_minmax(0,1fr)] sm:items-baseline sm:gap-4">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-[13px] text-foreground">{children}</dd>
    </div>
  );
}

export default async function UserDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (!can(actor.role, "users.view")) {
    redirect("/dashboard");
  }

  const { id } = await params;
  const query = await searchParams;

  let user;

  try {
    user = await getUserDetail(actor, id);
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
    ) {
      notFound();
    }

    throw error;
  }

  const manageable = canManageTarget(actor, {
    id: user.id,
    role: user.role,
  });
  const isOwnAccount = actor.id === user.id;
  const created = query.created === "1";
  const updated = query.updated === "1";

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/team/users">
            <ArrowLeft aria-hidden="true" />
            All users
          </Link>
        </Button>
        <PageHeader
          title={user.name}
          description={user.email}
          actions={
            manageable ? (
              <>
                <EditUserDialog
                  userId={user.id}
                  defaultValues={{
                    name: user.name,
                    email: user.email,
                    phone: user.phone,
                    role: user.role,
                  }}
                  roles={assignableRoles(actor.role)}
                />
                <UserStatusButton
                  userId={user.id}
                  userName={user.name}
                  isActive={user.isActive}
                />
              </>
            ) : isOwnAccount ? (
              <Button asChild variant="outline">
                <Link href="/profile">Open my profile</Link>
              </Button>
            ) : null
          }
        />
      </div>

      {created || updated ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-success/20 bg-success/10 px-4 py-2.5 text-[13px] text-success"
        >
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {created ? "User created." : "User updated."}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Panel title="Account details">
            <dl className="divide-y divide-border/70 px-5">
              <DetailRow label="Full name">{user.name}</DetailRow>
              <DetailRow label="Email">{user.email}</DetailRow>
              <DetailRow label="Phone">{user.phone}</DetailRow>
              <DetailRow label="Role">
                <RoleBadge role={user.role} />
              </DetailRow>
              <DetailRow label="Account status">
                <StatusBadge tone={user.isActive ? "success" : "neutral"}>
                  {user.isActive ? "Active" : "Inactive"}
                </StatusBadge>
              </DetailRow>
              <DetailRow label="Created">{formatDate(user.createdAt)}</DetailRow>
              <DetailRow label="Last updated">
                {formatDateTime(user.updatedAt)}
              </DetailRow>
              <DetailRow label="Last login">
                {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}
              </DetailRow>
              <DetailRow label="Presence">
                {user.presenceStatus ? (
                  <span className="capitalize">
                    {user.presenceStatus.toLowerCase().replace("_", " ")}
                  </span>
                ) : (
                  "Not recorded"
                )}
              </DetailRow>
            </dl>
          </Panel>

          <Panel
            title="Team membership"
            description="One primary team per agent in this stage."
          >
            <div className="px-5 py-4">
              {user.team ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <UserRoundCog
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                    />
                    <div>
                      <Link
                        href={`/team/${user.team.id}`}
                        className="text-[13px] font-medium text-foreground hover:text-accent"
                      >
                        {user.team.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">Primary team</p>
                    </div>
                  </div>
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/team/${user.team.id}`}>View team</Link>
                  </Button>
                </div>
              ) : (
                <p className="text-[13px] text-muted-foreground">
                  This user is not assigned to a team.
                </p>
              )}

              {user.managedTeams.length > 0 ? (
                <div className="mt-4">
                  <p className="text-xs font-medium text-muted-foreground">
                    Manages
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {user.managedTeams.map((team) => (
                      <li key={team.id}>
                        <Link
                          href={`/team/${team.id}`}
                          className="text-[13px] text-foreground hover:text-accent hover:underline"
                        >
                          {team.name}
                          {team.isActive ? "" : " (inactive)"}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel
            title="Access"
            description="Role-based permissions are enforced on the server."
          >
            <div className="space-y-4 px-5 py-4">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Role</p>
                <div className="mt-1.5">
                  <RoleBadge role={user.role} />
                </div>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Status</p>
                <div className="mt-1.5">
                  <StatusBadge tone={user.isActive ? "success" : "neutral"}>
                    {user.isActive ? "Can sign in" : "Sign-in blocked"}
                  </StatusBadge>
                </div>
              </div>
              {manageable ? (
                <ResetPasswordDialog
                  userId={user.id}
                  userName={user.name}
                />
              ) : null}
              {!manageable && !isOwnAccount ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  Your role can view this account but cannot change it.
                </p>
              ) : null}
              {isOwnAccount ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  Use your profile page to change your own details or password.
                </p>
              ) : null}
            </div>
          </Panel>

          <Panel title="Audit trail">
            <p className="px-5 py-4 text-[13px] leading-6 text-muted-foreground">
              Administrative changes to this account are recorded in the audit
              log with the acting user and timestamp.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
