"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { canAny } from "@/lib/auth/permissions";
import { navSections, type NavItem, type NavSection } from "@/lib/navigation";
import type { Role } from "@/lib/roles";
import { cn } from "@/lib/utils";

function activeHrefForPath(pathname: string): string | undefined {
  return navSections
    .flatMap((section) => section.items)
    .map((item) => item.href)
    .filter(
      (href) => pathname === href || pathname.startsWith(`${href}/`),
    )
    .sort((a, b) => b.length - a.length)[0];
}

function visibleSections(role: Role): NavSection[] {
  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => canAny(role, item.visibility)),
    }))
    .filter((section) => section.items.length > 0);
}

function SidebarBrand({
  collapsed = false,
  className,
}: {
  collapsed?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-16 shrink-0 items-center border-b border-sidebar-border",
        collapsed ? "justify-center px-0" : "gap-3 px-5",
        className,
      )}
    >
      <Link
        href="/dashboard"
        aria-label="ArthoVista overview"
        className={cn(
          "flex items-center gap-3 rounded-md focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar focus-visible:outline-none",
          collapsed && "justify-center",
        )}
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/[0.07] ring-1 ring-white/10 ring-inset">
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="size-5"
            fill="none"
          >
            <path
              d="M5.5 18.5 12 5.5l6.5 13"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-white"
            />
            <path
              d="M9 14h6"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              className="text-[#7fa9ff]"
            />
          </svg>
        </span>
        {!collapsed ? (
          <span className="flex flex-col">
            <span className="text-[15px] leading-5 font-semibold tracking-[-0.01em] text-white">
              ArthoVista
            </span>
            <span className="mt-0.5 text-[10.5px] leading-4 font-medium text-sidebar-muted">
              Sales operations
            </span>
          </span>
        ) : null}
      </Link>
    </div>
  );
}

function NavLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active = activeHrefForPath(pathname) === item.href;
  const Icon = item.icon;

  const link = (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "group relative flex h-9 items-center gap-3 rounded-md text-[13px] font-medium transition-colors",
        "focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar focus-visible:outline-none",
        collapsed ? "w-full justify-center px-0" : "px-2.5",
        active
          ? "bg-sidebar-accent text-white"
          : "text-sidebar-muted hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-1/2 left-0 h-4 w-0.5 -translate-y-1/2 rounded-full bg-[#7fa9ff] transition-opacity",
          active ? "opacity-100" : "opacity-0",
        )}
      />
      <Icon
        aria-hidden="true"
        className="size-[18px] shrink-0"
        strokeWidth={active ? 2.1 : 1.8}
      />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
    </Link>
  );

  if (!collapsed) {
    return link;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

function SidebarNavList({
  collapsed,
  role,
  onNavigate,
}: {
  collapsed: boolean;
  role: Role;
  onNavigate?: () => void;
}) {
  const sections = visibleSections(role);

  return (
    <div className={cn("space-y-5", collapsed && "space-y-3")}>
      {sections.map((section, index) => (
        <div key={section.label}>
          {collapsed ? (
            index > 0 ? (
              <div
                aria-hidden="true"
                className="mx-2 mb-3 h-px bg-sidebar-border"
              />
            ) : null
          ) : (
            <p className="mb-1.5 px-2.5 text-[10.5px] font-semibold tracking-[0.06em] text-sidebar-muted/80 uppercase">
              {section.label}
            </p>
          )}
          <ul className="space-y-0.5">
            {section.items.map((item) => (
              <li key={item.href}>
                <NavLink
                  item={item}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

interface AppSidebarProps {
  collapsed: boolean;
  role: Role;
  onToggleCollapse: () => void;
}

export function AppSidebar({
  collapsed,
  role,
  onToggleCollapse,
}: AppSidebarProps) {
  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-out lg:flex",
        collapsed ? "w-[76px]" : "w-[264px]",
      )}
    >
      <SidebarBrand collapsed={collapsed} />
      <TooltipProvider>
        <nav
          aria-label="Main navigation"
          className="scrollbar-thin flex-1 overflow-x-hidden overflow-y-auto px-3 py-4"
        >
          <SidebarNavList collapsed={collapsed} role={role} />
        </nav>
      </TooltipProvider>
      <div className="border-t border-sidebar-border p-3">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          className={cn(
            "flex h-9 w-full items-center gap-2.5 rounded-md text-[13px] font-medium text-sidebar-muted transition-colors",
            "hover:bg-sidebar-accent hover:text-sidebar-foreground",
            "focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar focus-visible:outline-none",
            collapsed ? "justify-center px-0" : "px-2.5",
          )}
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden="true" className="size-4" />
          ) : (
            <>
              <PanelLeftClose aria-hidden="true" className="size-4" />
              <span>Collapse sidebar</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}

interface MobileSidebarProps {
  open: boolean;
  role: Role;
  onOpenChange: (open: boolean) => void;
}

export function MobileSidebar({ open, role, onOpenChange }: MobileSidebarProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" showCloseButton>
        <SheetTitle className="sr-only">Main navigation</SheetTitle>
        <SheetDescription className="sr-only">
          Navigate between ArthoVista workspaces.
        </SheetDescription>
        <SidebarBrand className="pr-12" />
        <nav
          aria-label="Mobile navigation"
          className="scrollbar-thin flex-1 overflow-y-auto px-3 py-4"
        >
          <SidebarNavList
            collapsed={false}
            role={role}
            onNavigate={() => onOpenChange(false)}
          />
        </nav>
        <div className="border-t border-sidebar-border px-5 py-3">
          <p className="text-[11px] text-sidebar-muted">
            ArthoVista Cloud Dialer · Stage 2
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
