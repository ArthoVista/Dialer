import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Search, UserRoundX } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RoleBadge } from "@/components/users/role-badge";
import { UserCreateDialog } from "@/app/(app)/team/users/user-create-dialog";
import { assignableRoles } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatDate, formatDateTime } from "@/lib/format";
import { listUsers } from "@/lib/services/users";
import { ROLES, ROLE_LABELS } from "@/lib/roles";
import { userListQuerySchema } from "@/lib/validation/users";

export const metadata: Metadata = {
  title: "Users",
};

const selectClassName =
  "h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (!can(actor.role, "users.view")) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const parsed = userListQuerySchema.safeParse({
    q: typeof params.q === "string" ? params.q : undefined,
    role: typeof params.role === "string" ? params.role : undefined,
    status: typeof params.status === "string" ? params.status : undefined,
    page: typeof params.page === "string" ? params.page : undefined,
  });
  const query = parsed.success
    ? parsed.data
    : { q: undefined, role: undefined, status: undefined, page: undefined };
  const result = await listUsers(actor, query);

  const buildPageHref = (page: number) => {
    const nextParams = new URLSearchParams();

    if (query.q) nextParams.set("q", query.q);
    if (query.role) nextParams.set("role", query.role);
    if (query.status) nextParams.set("status", query.status);
    nextParams.set("page", String(page));

    return `/team/users?${nextParams.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description="Accounts, roles and access across the workspace."
        actions={
          can(actor.role, "users.manage") ? (
            <UserCreateDialog roles={assignableRoles(actor.role)} />
          ) : null
        }
      />

      <Panel
        title="All users"
        description={`${result.total} ${result.total === 1 ? "account" : "accounts"} match this view`}
        bodyClassName="divide-y divide-border/80"
      >
        <div className="flex flex-wrap items-end gap-2 px-5 py-4">
          <form
            action="/team/users"
            method="get"
            className="flex flex-1 flex-wrap items-end gap-2"
          >
            <div className="min-w-[190px] flex-1 sm:max-w-xs">
              <label
                htmlFor="user-search"
                className="mb-1 block text-[11px] font-medium text-muted-foreground"
              >
                Search
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="user-search"
                  name="q"
                  type="search"
                  defaultValue={query.q ?? ""}
                  placeholder="Name, email or phone"
                  className="h-9 pl-9"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="user-role"
                className="mb-1 block text-[11px] font-medium text-muted-foreground"
              >
                Role
              </label>
              <select
                id="user-role"
                name="role"
                defaultValue={query.role ?? ""}
                className={selectClassName}
              >
                <option value="">All roles</option>
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="user-status"
                className="mb-1 block text-[11px] font-medium text-muted-foreground"
              >
                Status
              </label>
              <select
                id="user-status"
                name="status"
                defaultValue={query.status ?? ""}
                className={selectClassName}
              >
                <option value="">Any status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            <Button type="submit" variant="outline">
              Apply
            </Button>
            <Button type="button" variant="ghost" asChild>
              <Link href="/team/users">Reset</Link>
            </Button>
          </form>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <caption className="sr-only">Workspace user accounts</caption>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Team</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last login</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center">
                    <div className="flex flex-col items-center gap-1 text-muted-foreground">
                      <UserRoundX
                        aria-hidden="true"
                        className="size-5 text-muted-foreground/70"
                      />
                      <p className="text-[13px] font-medium text-foreground">
                        No users match these filters
                      </p>
                      <p className="text-xs">Try a different search or filter.</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                result.users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <Link
                        href={`/team/users/${user.id}`}
                        className="group flex min-w-0 flex-col"
                      >
                        <span className="truncate font-medium text-foreground group-hover:text-accent">
                          {user.name}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {user.email}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <RoleBadge role={user.role} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {user.team ? (
                        <Link
                          href={`/team/${user.team.id}`}
                          className="hover:text-foreground hover:underline"
                        >
                          {user.team.name}
                        </Link>
                      ) : (
                        "Unassigned"
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={user.isActive ? "success" : "neutral"}>
                        {user.isActive ? "Active" : "Inactive"}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(user.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Button
                        asChild
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Open ${user.name}`}
                      >
                        <Link href={`/team/users/${user.id}`}>
                          <ChevronRight aria-hidden="true" className="size-4" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <p className="text-xs text-muted-foreground">
            Page {result.page} of {result.pageCount}
          </p>
          <div className="flex items-center gap-2">
            <Button
              asChild={result.page > 1}
              variant="outline"
              size="sm"
              disabled={result.page <= 1}
            >
              {result.page > 1 ? (
                <Link href={buildPageHref(result.page - 1)}>Previous</Link>
              ) : (
                <span>
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                  Previous
                </span>
              )}
            </Button>
            <Button
              asChild={result.page < result.pageCount}
              variant="outline"
              size="sm"
              disabled={result.page >= result.pageCount}
            >
              {result.page < result.pageCount ? (
                <Link href={buildPageHref(result.page + 1)}>Next</Link>
              ) : (
                <span>
                  Next
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </span>
              )}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
