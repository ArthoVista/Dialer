import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { db } from "@/lib/db";
import type { Role } from "@/lib/roles";
import { getRequestMeta } from "@/lib/auth/request-meta";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  generateSessionToken,
  hashSessionToken,
  isSessionExpired,
  sessionExpiry,
} from "@/lib/auth/session-token";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  avatarUrl: string | null;
}

export interface AuthSession {
  sessionId: string;
  expiresAt: Date;
  user: SessionUser;
}

const MAX_SESSIONS_PER_USER = 5;

async function readSession(): Promise<AuthSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return null;
  }

  let tokenHash: string;

  try {
    tokenHash = hashSessionToken(token);
  } catch {
    return null;
  }

  const session = await db.session.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      expiresAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          avatarUrl: true,
          isActive: true,
        },
      },
    },
  });

  if (!session) {
    return null;
  }

  if (isSessionExpired(session.expiresAt) || !session.user.isActive) {
    await db.session
      .delete({ where: { id: session.id } })
      .catch(() => undefined);
    return null;
  }

  return {
    sessionId: session.id,
    expiresAt: session.expiresAt,
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      phone: session.user.phone,
      role: session.user.role as Role,
      avatarUrl: session.user.avatarUrl,
    },
  };
}

/** Cached for one request. Always validates against the database. */
export const getSession = cache(readSession);

export async function requireUser(): Promise<SessionUser> {
  const session = await getSession();

  if (!session) {
    redirect("/login");
  }

  return session.user;
}

export async function createSession(
  userId: string,
  currentSessionId?: string | null,
): Promise<void> {
  const meta = await getRequestMeta();
  const token = generateSessionToken();
  const expiresAt = sessionExpiry();

  await db.session.create({
    data: {
      tokenHash: hashSessionToken(token),
      userId,
      expiresAt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    },
  });

  const olderSessions = await db.session.findMany({
    where: { userId, ...(currentSessionId ? { id: { not: currentSessionId } } : {}) },
    orderBy: { createdAt: "desc" },
    skip: MAX_SESSIONS_PER_USER - 1,
    select: { id: true },
  });

  if (olderSessions.length > 0) {
    await db.session.deleteMany({
      where: { id: { in: olderSessions.map((session) => session.id) } },
    });
  }

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function destroyCurrentSession(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return null;
  }

  try {
    const session = await db.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      select: { id: true, userId: true },
    });

    if (session) {
      await db.session.delete({ where: { id: session.id } });
    }

    return session?.userId ?? null;
  } finally {
    cookieStore.delete(SESSION_COOKIE_NAME);
  }
}

export async function revokeOtherSessions(
  userId: string,
  currentSessionId: string,
): Promise<void> {
  await db.session.deleteMany({
    where: { userId, id: { not: currentSessionId } },
  });
}

export async function deleteUserSessions(userId: string): Promise<void> {
  await db.session.deleteMany({ where: { userId } });
}
