"use client";

import * as React from "react";

import { AppSidebar, MobileSidebar } from "@/components/layout/app-sidebar";
import { PresenceHeartbeat } from "@/components/layout/presence-heartbeat";
import { Topbar } from "@/components/layout/topbar";
import type { SessionUser } from "@/lib/auth/session";
import type { AgentStatusValue } from "@/lib/presence/transitions";

export function AppShell({
  children,
  user,
  presenceStatus,
}: {
  children: React.ReactNode;
  user: SessionUser;
  presenceStatus: AgentStatusValue;
}) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <div className="flex min-h-dvh bg-background">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <AppSidebar
        collapsed={collapsed}
        role={user.role}
        onToggleCollapse={() => setCollapsed((value) => !value)}
      />
      <MobileSidebar
        open={mobileOpen}
        role={user.role}
        onOpenChange={setMobileOpen}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={user}
          presenceStatus={presenceStatus}
          onOpenNav={() => setMobileOpen(true)}
        />
        <main id="main-content" className="flex-1">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {children}
          </div>
        </main>
      </div>
      <PresenceHeartbeat />
    </div>
  );
}
