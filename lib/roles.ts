export const ROLES = ["SUPER_ADMIN", "ADMIN", "MANAGER", "AGENT"] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super admin",
  ADMIN: "Admin",
  MANAGER: "Manager",
  AGENT: "Agent",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  SUPER_ADMIN: "Full access to every workspace and setting.",
  ADMIN: "Manages users, teams and the sales operation.",
  MANAGER: "Manages one assigned sales team.",
  AGENT: "Works assigned leads and personal reports.",
};

/** Higher number means more authority. Used for escalation guards. */
export const ROLE_RANK: Record<Role, number> = {
  SUPER_ADMIN: 4,
  ADMIN: 3,
  MANAGER: 2,
  AGENT: 1,
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function roleRank(role: Role): number {
  return ROLE_RANK[role];
}
