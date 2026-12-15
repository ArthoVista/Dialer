"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  KeyRound,
  LogOut,
  Menu,
  Settings,
  UserCog,
  UserRound,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SearchInput } from "@/components/shared/search-input";
import { UserAvatar } from "@/components/shared/user-avatar";
import { logoutAction } from "@/lib/actions/auth";
import { updatePresenceAction } from "@/lib/actions/presence";
import type { SessionUser } from "@/lib/auth/session";
import { can, canAny } from "@/lib/auth/permissions";
import { getPageTitle } from "@/lib/navigation";
import {
  STATUS_LABELS,
  manualStatusTargets,
  type AgentStatusValue,
} from "@/lib/presence/transitions";
import { ROLE_LABELS } from "@/lib/roles";
import { cn } from "@/lib/utils";

const statusDotStyles: Record<AgentStatusValue, string> = {
  OFFLINE: "bg-slate-400",
  AVAILABLE: "bg-emerald-500",
  ON_CALL: "bg-blue-500",
  WRAP_UP: "bg-violet-500",
  BREAK: "bg-sky-500",
  PAUSED: "bg-amber-500",
};

const manualOptions: AgentStatusValue[] = [
  "AVAILABLE",
  "BREAK",
  "PAUSED",
  "OFFLINE",
];

interface TopbarProps {
  user: SessionUser;
  presenceStatus: AgentStatusValue;
  onOpenNav: () => void;
}

export function Topbar({ user, presenceStatus, onOpenNav }: TopbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const pageTitle = getPageTitle(pathname);
  const [isPending, startTransition] = React.useTransition();
  const [presenceError, setPresenceError] = React.useState<string | null>(null);
  const validTargets = manualStatusTargets(presenceStatus);

  const changeStatus = (status: AgentStatusValue) => {
    setPresenceError(null);
    startTransition(async () => {
      const result = await updatePresenceAction(status);

      if (!result.ok) {
        setPresenceError(result.message ?? "Could not update your status.");
        return;
      }

      router.refresh();
    });
  };

  const signOut = () => {
    startTransition(async () => {
      await logoutAction();
    });
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b border-border bg-surface/95 px-4 backdrop-blur-md sm:px-6">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        onClick={onOpenNav}
        aria-label="Open navigation"
      >
        <Menu className="size-5" />
      </Button>

      <div className="min-w-0">
        <nav aria-label="Breadcrumb" className="hidden md:block">
          <ol className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <li>
              <Link
                href="/dashboard"
                className="rounded-sm transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                ArthoVista
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 text-muted-foreground/60" />
            </li>
            <li aria-current="page" className="font-medium text-foreground">
              {pageTitle}
            </li>
          </ol>
        </nav>
        <p className="truncate text-sm font-semibold text-foreground md:hidden">
          {pageTitle}
        </p>
      </div>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
        <SearchInput
          containerClassName="hidden w-64 md:block xl:w-80"
          className="bg-background"
          placeholder="Search leads, calls, agents"
        />

        <div className="hidden h-6 w-px bg-border md:block" aria-hidden="true" />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={isPending}
              aria-label={`Agent availability: ${STATUS_LABELS[presenceStatus]}`}
              className="flex h-8 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-60"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  statusDotStyles[presenceStatus],
                )}
              />
              <span className="hidden sm:inline">
                {STATUS_LABELS[presenceStatus]}
              </span>
              <ChevronDown
                aria-hidden="true"
                className="size-3.5 text-muted-foreground"
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>Availability</DropdownMenuLabel>
            {manualOptions.map((option) => {
              const isCurrent = option === presenceStatus;
              const isValid = validTargets.includes(option);

              return (
                <DropdownMenuItem
                  key={option}
                  disabled={isPending || isCurrent || !isValid}
                  onSelect={(event) => {
                    event.preventDefault();
                    if (isValid && !isCurrent) changeStatus(option);
                  }}
                  className="justify-between"
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 rounded-full",
                        statusDotStyles[option],
                      )}
                    />
                    {STATUS_LABELS[option]}
                  </span>
                  {isCurrent ? (
                    <Check aria-hidden="true" className="size-3.5 !text-accent" />
                  ) : null}
                </DropdownMenuItem>
              );
            })}
            {presenceError ? (
              <>
                <DropdownMenuSeparator />
                <p
                  role="alert"
                  className="px-2.5 py-1 text-[11px] leading-4 text-destructive"
                >
                  {presenceError}
                </p>
              </>
            ) : (
              <>
                <DropdownMenuSeparator />
                <p className="px-2.5 py-1 text-[11px] leading-4 text-muted-foreground">
                  Status is saved to the database. An open tab is not proof of
                  presence.
                </p>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="relative text-muted-foreground"
              aria-label="Notifications"
            >
              <Bell className="size-[18px]" />
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent ring-2 ring-surface"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel>Notifications</DropdownMenuLabel>
            <DropdownMenuItem disabled>
              <span className="font-medium">No notifications yet</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <p className="px-2.5 py-1 text-[11px] leading-4 text-muted-foreground">
              Live notifications arrive with the real-time stage.
            </p>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2.5 rounded-md py-1 pr-1 pl-1 transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
              aria-label="Open profile menu"
            >
              <UserAvatar name={user.name} />
              <span className="hidden text-left xl:block">
                <span className="block text-[13px] leading-4 font-medium text-foreground">
                  {user.name}
                </span>
                <span className="block text-[11px] leading-4 text-muted-foreground">
                  {ROLE_LABELS[user.role]}
                </span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className="hidden size-3.5 text-muted-foreground xl:block"
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <div className="px-2.5 py-2">
              <p className="text-[13px] font-semibold text-foreground">
                {user.name}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {user.email}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {ROLE_LABELS[user.role]}
              </p>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/profile">
                <UserRound aria-hidden="true" />
                My profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/profile#change-password">
                <KeyRound aria-hidden="true" />
                Change password
              </Link>
            </DropdownMenuItem>
            {canAny(user.role, ["teams.viewAll", "teams.manageAssigned"]) ? (
              <DropdownMenuItem asChild>
                <Link href="/team">
                  <UserCog aria-hidden="true" />
                  Team management
                </Link>
              </DropdownMenuItem>
            ) : null}
            {can(user.role, "users.view") ? (
              <DropdownMenuItem asChild>
                <Link href="/team/users">
                  <Users aria-hidden="true" />
                  Users
                </Link>
              </DropdownMenuItem>
            ) : null}
            {can(user.role, "settings.manage") ? (
              <DropdownMenuItem asChild>
                <Link href="/settings">
                  <Settings aria-hidden="true" />
                  Workspace settings
                </Link>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={isPending}
              onSelect={(event) => {
                event.preventDefault();
                signOut();
              }}
            >
              <LogOut aria-hidden="true" />
              {isPending ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
