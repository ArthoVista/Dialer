import {
  CalendarClock,
  ChartNoAxesCombined,
  History,
  LayoutDashboard,
  Megaphone,
  PhoneCall,
  Settings,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Show the item when the role has at least one of these permissions. */
  visibility: Permission[];
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export const navSections: NavSection[] = [
  {
    label: "Workspace",
    items: [
      {
        label: "Overview",
        href: "/dashboard",
        icon: LayoutDashboard,
        visibility: ["dashboard.view"],
      },
      {
        label: "Dialer",
        href: "/dialer",
        icon: PhoneCall,
        visibility: ["workspace.access"],
      },
      {
        label: "Leads",
        href: "/leads",
        icon: Users,
        visibility: ["leads.viewAll", "leads.viewTeam", "leads.viewAssigned"],
      },
      {
        label: "Campaigns",
        href: "/campaigns",
        icon: Megaphone,
        visibility: ["campaigns.view"],
      },
    ],
  },
  {
    label: "Operations",
    items: [
      {
        label: "Follow-ups",
        href: "/follow-ups",
        icon: CalendarClock,
        visibility: ["workspace.access"],
      },
      {
        label: "Call History",
        href: "/call-history",
        icon: History,
        visibility: ["workspace.access"],
      },
    ],
  },
  {
    label: "Insights",
    items: [
      {
        label: "Reports",
        href: "/reports",
        icon: ChartNoAxesCombined,
        visibility: ["reports.viewAll", "reports.viewTeam", "reports.viewSelf"],
      },
    ],
  },
  {
    label: "Administration",
    items: [
      {
        label: "Team Management",
        href: "/team",
        icon: UserCog,
        visibility: ["teams.viewAll", "teams.manageAssigned"],
      },
      {
        label: "Users",
        href: "/team/users",
        icon: Users,
        visibility: ["users.view"],
      },
      {
        label: "Settings",
        href: "/settings",
        icon: Settings,
        visibility: ["settings.manage"],
      },
    ],
  },
];

export const pageTitles: Record<string, string> = {
  "/dashboard": "Overview",
  "/dialer": "Dialer",
  "/leads": "Leads",
  "/campaigns": "Campaigns",
  "/campaigns/new": "Create campaign",
  "/follow-ups": "Follow-ups",
  "/call-history": "Call History",
  "/reports": "Reports",
  "/team": "Team Management",
  "/team/users": "Users",
  "/profile": "My Profile",
  "/settings": "Settings",
  "/settings/telephony": "Telephony",
};

export function getPageTitle(pathname: string): string {
  if (pageTitles[pathname]) {
    return pageTitles[pathname];
  }

  if (pathname.startsWith("/campaigns/") && pathname.endsWith("/edit")) {
    return "Edit campaign";
  }

  if (pathname.startsWith("/campaigns/")) {
    return "Campaign details";
  }

  if (pathname.startsWith("/team/users/")) {
    return "User details";
  }

  if (pathname.startsWith("/team/")) {
    return "Team details";
  }

  return "Overview";
}
