import { describe, expect, it } from "vitest";

import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  can,
  type Permission,
} from "@/lib/auth/permissions";
import {
  assignableRoles,
  canManageTarget,
  canManageUserRole,
} from "@/lib/auth/authorization";
import { ROLES } from "@/lib/roles";

function effectivePermissions(role: (typeof ROLES)[number]): Permission[] {
  return PERMISSIONS.filter((permission) => can(role, permission));
}

describe("central permission matrix", () => {
  it("gives the super admin every permission", () => {
    expect(effectivePermissions("SUPER_ADMIN")).toEqual([...PERMISSIONS]);
  });

  it("lets admins manage users and teams but not super admins", () => {
    expect(can("ADMIN", "users.view")).toBe(true);
    expect(can("ADMIN", "users.manage")).toBe(true);
    expect(can("ADMIN", "teams.manageAll")).toBe(true);
    expect(can("ADMIN", "teams.manageAssigned")).toBe(false);
    expect(canManageUserRole("ADMIN", "SUPER_ADMIN")).toBe(false);
    expect(canManageUserRole("ADMIN", "ADMIN")).toBe(false);
    expect(canManageUserRole("ADMIN", "MANAGER")).toBe(true);
    expect(canManageUserRole("ADMIN", "AGENT")).toBe(true);
  });

  it("gives managers only their assigned team permissions", () => {
    expect(can("MANAGER", "teams.manageAssigned")).toBe(true);
    expect(can("MANAGER", "teams.viewAll")).toBe(false);
    expect(can("MANAGER", "users.view")).toBe(false);
    expect(can("MANAGER", "leads.viewTeam")).toBe(true);
    expect(can("MANAGER", "reports.viewTeam")).toBe(true);
    expect(can("MANAGER", "settings.manage")).toBe(false);
  });

  it("gives agents only personal scope", () => {
    expect(can("AGENT", "leads.viewAssigned")).toBe(true);
    expect(can("AGENT", "reports.viewSelf")).toBe(true);
    expect(can("AGENT", "leads.viewAll")).toBe(false);
    expect(can("AGENT", "teams.manageAssigned")).toBe(false);
    expect(can("AGENT", "users.view")).toBe(false);
    expect(can("AGENT", "presence.manage")).toBe(true);
  });

  it("never grants users.manage to a role that cannot view users", () => {
    for (const role of ROLES) {
      if (can(role, "users.manage")) {
        expect(can(role, "users.view")).toBe(true);
      }
    }
  });

  it("keeps role permission lists free of unknown permissions", () => {
    const valid = new Set<string>(PERMISSIONS);

    for (const role of ROLES) {
      for (const permission of ROLE_PERMISSIONS[role]) {
        expect(valid.has(permission)).toBe(true);
      }
    }
  });
});

describe("role assignment guards", () => {
  it("limits admin assignments to manager and agent", () => {
    expect(assignableRoles("ADMIN")).toEqual(["MANAGER", "AGENT"]);
  });

  it("lets only super admins create super admins", () => {
    expect(assignableRoles("SUPER_ADMIN")).toContain("SUPER_ADMIN");
    expect(assignableRoles("MANAGER")).toEqual([]);
    expect(assignableRoles("AGENT")).toEqual([]);
  });

  it("prevents self-management through admin actions", () => {
    expect(
      canManageTarget(
        { id: "user-1", role: "SUPER_ADMIN" },
        { id: "user-1", role: "AGENT" },
      ),
    ).toBe(false);
  });

  it("prevents an admin from managing a super admin", () => {
    expect(
      canManageTarget(
        { id: "admin-1", role: "ADMIN" },
        { id: "super-1", role: "SUPER_ADMIN" },
      ),
    ).toBe(false);
  });
});
