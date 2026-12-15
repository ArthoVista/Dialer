"use server";

import { redirect } from "next/navigation";

import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { ActionState } from "@/lib/actions/types";
import { recordAudit } from "@/lib/auth/audit";
import {
  verifyAgainstDummyPassword,
  verifyPassword,
} from "@/lib/auth/password";
import { isLoginRateLimited, recordLoginAttempt } from "@/lib/auth/rate-limit";
import { getRequestMeta } from "@/lib/auth/request-meta";
import {
  createSession,
  destroyCurrentSession,
  getSession,
} from "@/lib/auth/session";
import { markTelephonyDisconnectedOnLogout } from "@/lib/services/telephony";
import { forcePresenceOffline } from "@/lib/services/presence";
import { loginSchema } from "@/lib/validation/auth";
import { fieldErrorsFromZod } from "@/lib/validation/shared";
import { errorName, log } from "@/lib/observability/logger";

const INVALID_CREDENTIALS = "Email or password is not correct.";

function safeNextPath(value: FormDataEntryValue | null): string {
  const path = typeof value === "string" ? value : "";

  if (path.startsWith("/") && !path.startsWith("//")) {
    return path;
  }

  return "/dashboard";
}

export async function loginAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  const nextPath = safeNextPath(formData.get("next"));
  const meta = await getRequestMeta();

  try {
    if (await isLoginRateLimited(parsed.data.email, meta.ipAddress)) {
      return {
        status: "error",
        message: "Too many sign-in attempts. Wait 15 minutes and try again.",
      };
    }

    const user = await db.user.findUnique({
      where: { email: parsed.data.email },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        passwordHash: true,
      },
    });

    if (!user) {
      await verifyAgainstDummyPassword(parsed.data.password);
      await recordLoginAttempt({
        email: parsed.data.email,
        ipAddress: meta.ipAddress,
        success: false,
      });
      return { status: "error", message: INVALID_CREDENTIALS };
    }

    const passwordValid = await verifyPassword(
      user.passwordHash,
      parsed.data.password,
    );

    if (!passwordValid || !user.isActive) {
      await recordLoginAttempt({
        email: parsed.data.email,
        ipAddress: meta.ipAddress,
        success: false,
      });
      await recordAudit({
        actorId: null,
        action: "LOGIN_FAILED",
        entityType: "auth",
        metadata: { email: parsed.data.email, reason: "invalid_credentials" },
        ipAddress: meta.ipAddress,
      });
      // The same message and flow is used for inactive accounts.
      return { status: "error", message: INVALID_CREDENTIALS };
    }

    await db.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await db.agentPresence.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });

    await recordLoginAttempt({
      email: parsed.data.email,
      ipAddress: meta.ipAddress,
      success: true,
    });

    await recordAudit({
      actorId: user.id,
      action: "LOGIN",
      entityType: "auth",
      entityId: user.id,
      ipAddress: meta.ipAddress,
    });

    await createSession(user.id);
  } catch (error) {
    if (error instanceof AppError) {
      return { status: "error", message: error.message };
    }

    log("error", "login_failed", { errorName: errorName(error) });
    return {
      status: "error",
      message: "Sign-in is unavailable right now. Try again.",
    };
  }

  redirect(nextPath);
}

export async function logoutAction(): Promise<void> {
  const session = await getSession();
  const meta = await getRequestMeta();

  if (session) {
    try {
      await forcePresenceOffline(session.user.id, "Signed out");
      await markTelephonyDisconnectedOnLogout(session.user.id);
    } catch (error) {
      log("error", "logout_presence_clear_failed", { errorName: errorName(error) });
    }

    await recordAudit({
      actorId: session.user.id,
      action: "LOGOUT",
      entityType: "auth",
      entityId: session.user.id,
      ipAddress: meta.ipAddress,
    });
  }

  try {
    await destroyCurrentSession();
  } catch (error) {
    log("error", "logout_session_destroy_failed", { errorName: errorName(error) });
  }

  redirect("/login");
}

