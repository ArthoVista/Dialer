import { AppError } from "@/lib/errors";
import { can, type Permission } from "@/lib/auth/permissions";
import type { Role } from "@/lib/roles";

export interface Actor {
  id: string;
  role: Role;
}

export function requirePermission(actor: Actor, permission: Permission): void {
  if (!can(actor.role, permission)) {
    throw new AppError("FORBIDDEN", "You do not have permission to do this.");
  }
}

/** Roles an actor may create or assign. Admins cannot create admins or super admins. */
export function assignableRoles(actorRole: Role): Role[] {
  if (actorRole === "SUPER_ADMIN") {
    return ["SUPER_ADMIN", "ADMIN", "MANAGER", "AGENT"];
  }

  if (actorRole === "ADMIN") {
    return ["MANAGER", "AGENT"];
  }

  return [];
}

export function canManageUserRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === "SUPER_ADMIN") {
    return true;
  }

  if (actorRole === "ADMIN") {
    return targetRole === "MANAGER" || targetRole === "AGENT";
  }

  return false;
}

/** Self-service actions are handled separately, never by these admin checks. */
export function canManageTarget(
  actor: Actor,
  target: { id: string; role: Role },
): boolean {
  if (actor.id === target.id) {
    return false;
  }

  return canManageUserRole(actor.role, target.role);
}
