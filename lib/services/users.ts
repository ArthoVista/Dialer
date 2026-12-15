import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import {
  assignableRoles,
  canManageTarget,
  requirePermission,
} from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { recordAudit } from "@/lib/auth/audit";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { revokeOtherSessions } from "@/lib/auth/session";
import type { Role } from "@/lib/roles";

export interface UserListQuery {
  search?: string;
  role?: Role;
  status?: "active" | "inactive";
  page?: number;
  pageSize?: number;
}

export interface UserListRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  team: { id: string; name: string } | null;
}

export interface UserDetail extends UserListRow {
  updatedAt: Date;
  managedTeams: Array<{ id: string; name: string; isActive: boolean }>;
  presenceStatus: string | null;
}

const listSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  teamMembership: {
    select: { team: { select: { id: true, name: true } } },
  },
} satisfies Prisma.UserSelect;

function mapListRow(row: {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  teamMembership: { team: { id: string; name: string } } | null;
}): UserListRow {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
    team: row.teamMembership?.team ?? null,
  };
}

export async function listUsers(
  actor: Actor,
  query: UserListQuery = {},
): Promise<{
  users: UserListRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}> {
  requirePermission(actor, "users.view");

  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(50, Math.max(5, query.pageSize ?? 10));
  const where: Prisma.UserWhereInput = {};

  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: "insensitive" } },
      { email: { contains: query.search, mode: "insensitive" } },
      { phone: { contains: query.search, mode: "insensitive" } },
    ];
  }

  if (query.role) where.role = query.role;
  if (query.status) where.isActive = query.status === "active";

  const [rows, total] = await db.$transaction([
    db.user.findMany({
      where,
      select: listSelect,
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.user.count({ where }),
  ]);

  return {
    users: rows.map(mapListRow),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getUserDetail(
  actor: Actor,
  userId: string,
): Promise<UserDetail> {
  requirePermission(actor, "users.view");

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      ...listSelect,
      updatedAt: true,
      managedTeams: { select: { id: true, name: true, isActive: true } },
      presence: { select: { status: true } },
    },
  });

  if (!user) {
    throw new AppError("NOT_FOUND", "User not found.");
  }

  return {
    ...mapListRow(user),
    updatedAt: user.updatedAt,
    managedTeams: user.managedTeams,
    presenceStatus: user.presence?.status ?? null,
  };
}

export async function listManagerOptions(
  actor: Actor,
): Promise<Array<{ id: string; name: string; email: string }>> {
  requirePermission(actor, "teams.viewAll");

  return db.user.findMany({
    where: { role: "MANAGER", isActive: true },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
}

async function ensureNotLastSuperAdmin(target: {
  id: string;
  role: Role;
  isActive: boolean;
}): Promise<void> {
  if (target.role !== "SUPER_ADMIN" || !target.isActive) {
    return;
  }

  const remaining = await db.user.count({
    where: {
      role: "SUPER_ADMIN",
      isActive: true,
      id: { not: target.id },
    },
  });

  if (remaining === 0) {
    throw new AppError(
      "CONFLICT",
      "At least one active super admin is required.",
    );
  }
}

async function assertEmailAvailable(
  email: string,
  excludeUserId?: string,
): Promise<void> {
  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existing && existing.id !== excludeUserId) {
    throw new AppError("CONFLICT", "A user with this email already exists.");
  }
}

export interface CreateUserInput {
  name: string;
  email: string;
  phone: string;
  role: Role;
  password: string;
}

export async function createUser(
  actor: Actor,
  input: CreateUserInput,
  ipAddress?: string | null,
): Promise<{ id: string }> {
  requirePermission(actor, "users.manage");

  if (!assignableRoles(actor.role).includes(input.role)) {
    throw new AppError("FORBIDDEN", "You cannot assign that role.");
  }

  await assertEmailAvailable(input.email);

  const passwordHash = await hashPassword(input.password);

  const user = await db.user.create({
    data: {
      name: input.name,
      email: input.email,
      phone: input.phone,
      role: input.role,
      passwordHash,
    },
    select: { id: true, role: true },
  });

  await recordAudit({
    actorId: actor.id,
    action: "USER_CREATED",
    entityType: "user",
    entityId: user.id,
    metadata: { role: user.role },
    ipAddress,
  });

  return { id: user.id };
}

export interface UpdateUserInput {
  name: string;
  email: string;
  phone: string;
  role: Role;
}

export async function updateUser(
  actor: Actor,
  userId: string,
  input: UpdateUserInput,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "users.manage");

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true },
  });

  if (!target) {
    throw new AppError("NOT_FOUND", "User not found.");
  }

  if (!canManageTarget(actor, target)) {
    throw new AppError("FORBIDDEN", "You cannot change this user.");
  }

  if (!assignableRoles(actor.role).includes(input.role)) {
    throw new AppError("FORBIDDEN", "You cannot assign that role.");
  }

  if (target.role === "SUPER_ADMIN" && input.role !== "SUPER_ADMIN") {
    await ensureNotLastSuperAdmin(target);
  }

  await assertEmailAvailable(input.email, userId);

  await db.user.update({
    where: { id: userId },
    data: {
      name: input.name,
      email: input.email,
      phone: input.phone,
      role: input.role,
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "USER_UPDATED",
    entityType: "user",
    entityId: userId,
    metadata: { fields: "name,email,phone,role" },
    ipAddress,
  });

  if (target.role !== input.role) {
    await recordAudit({
      actorId: actor.id,
      action: "USER_ROLE_CHANGED",
      entityType: "user",
      entityId: userId,
      metadata: { from: target.role, to: input.role },
      ipAddress,
    });
  }
}

export async function setUserActive(
  actor: Actor,
  userId: string,
  isActive: boolean,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "users.manage");

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true },
  });

  if (!target) {
    throw new AppError("NOT_FOUND", "User not found.");
  }

  if (!canManageTarget(actor, target)) {
    throw new AppError("FORBIDDEN", "You cannot change this user.");
  }

  if (!isActive) {
    await ensureNotLastSuperAdmin(target);
  }

  await db.user.update({ where: { id: userId }, data: { isActive } });

  if (!isActive) {
    await db.session.deleteMany({ where: { userId } });
    await db.agentPresence.updateMany({
      where: { userId, status: { not: "OFFLINE" } },
      data: { status: "OFFLINE", statusChangedAt: new Date() },
    });
  }

  await recordAudit({
    actorId: actor.id,
    action: isActive ? "USER_ACTIVATED" : "USER_DEACTIVATED",
    entityType: "user",
    entityId: userId,
    metadata: { isActive },
    ipAddress,
  });
}

export async function resetUserPassword(
  actor: Actor,
  userId: string,
  newPassword: string,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "users.manage");

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true },
  });

  if (!target) {
    throw new AppError("NOT_FOUND", "User not found.");
  }

  if (!canManageTarget(actor, target)) {
    throw new AppError("FORBIDDEN", "You cannot change this user.");
  }

  const passwordHash = await hashPassword(newPassword);

  await db.user.update({ where: { id: userId }, data: { passwordHash } });
  await db.session.deleteMany({ where: { userId } });

  await recordAudit({
    actorId: actor.id,
    action: "USER_PASSWORD_RESET",
    entityType: "user",
    entityId: userId,
    ipAddress,
  });
}

export async function updateOwnProfile(
  actor: Actor,
  input: { name: string; phone: string },
): Promise<void> {
  requirePermission(actor, "profile.update");

  await db.user.update({
    where: { id: actor.id },
    data: { name: input.name, phone: input.phone },
  });
}

export async function changeOwnPassword(
  actor: Actor,
  sessionId: string,
  input: { currentPassword: string; newPassword: string },
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "password.change");

  const user = await db.user.findUnique({
    where: { id: actor.id },
    select: { passwordHash: true },
  });

  if (!user) {
    throw new AppError("UNAUTHENTICATED", "Your session has ended.");
  }

  const currentValid = await verifyPassword(
    user.passwordHash,
    input.currentPassword,
  );

  if (!currentValid) {
    throw new AppError("INVALID", "Your current password is not correct.");
  }

  const passwordHash = await hashPassword(input.newPassword);

  await db.user.update({
    where: { id: actor.id },
    data: { passwordHash },
  });
  await revokeOtherSessions(actor.id, sessionId);

  await recordAudit({
    actorId: actor.id,
    action: "PASSWORD_CHANGED",
    entityType: "user",
    entityId: actor.id,
    ipAddress,
  });
}

export function canViewUsers(role: Role): boolean {
  return can(role, "users.view");
}
