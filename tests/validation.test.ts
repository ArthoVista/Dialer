import { describe, expect, it, vi } from "vitest";

import { changePasswordSchema, loginSchema } from "@/lib/validation/auth";
import {
  createUserSchema,
  resetUserPasswordSchema,
  updateProfileSchema,
} from "@/lib/validation/users";
import { addTeamMemberSchema, createTeamSchema } from "@/lib/validation/teams";
import { hashSessionToken, sessionExpiry } from "@/lib/auth/session-token";

vi.stubEnv("AUTH_SECRET", "test-secret-that-is-longer-than-32-characters");

describe("login validation", () => {
  it("normalises the email to lowercase", () => {
    const result = loginSchema.safeParse({
      email: "  Manager.A@ArthoVista.Test ",
      password: "x",
    });

    expect(result.success).toBe(true);
    expect(result.data?.email).toBe("manager.a@arthovista.test");
  });

  it("rejects an invalid email", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "x",
    });

    expect(result.success).toBe(false);
  });

  it("rejects an empty password", () => {
    const result = loginSchema.safeParse({
      email: "agent01@arthovista.test",
      password: "",
    });

    expect(result.success).toBe(false);
  });
});

describe("password validation", () => {
  it("requires at least 12 characters for a new password", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "old-password-value",
      newPassword: "short",
      confirmPassword: "short",
    });

    expect(result.success).toBe(false);
  });

  it("rejects mismatched confirmation", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "old-password-value",
      newPassword: "a-new-long-password",
      confirmPassword: "another-long-password",
    });

    expect(result.success).toBe(false);
    expect(
      result.error?.issues.some((issue) => issue.path[0] === "confirmPassword"),
    ).toBe(true);
  });

  it("accepts a valid password change", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "old-password-value",
      newPassword: "a-new-long-password",
      confirmPassword: "a-new-long-password",
    });

    expect(result.success).toBe(true);
  });

  it("requires matching administrative reset values", () => {
    const result = resetUserPasswordSchema.safeParse({
      newPassword: "temporary-password-1",
      confirmPassword: "temporary-password-2",
    });

    expect(result.success).toBe(false);
  });
});

describe("user validation", () => {
  it("accepts a valid agent account", () => {
    const result = createUserSchema.safeParse({
      name: "Test Agent",
      email: "Test.Agent@Example.test",
      phone: "+91 98765 43210",
      role: "AGENT",
      password: "a-long-enough-password",
    });

    expect(result.success).toBe(true);
    expect(result.data?.email).toBe("test.agent@example.test");
  });

  it("rejects an unknown role", () => {
    const result = createUserSchema.safeParse({
      name: "Test Agent",
      email: "test@example.test",
      phone: "+91 98765 43210",
      role: "OWNER",
      password: "a-long-enough-password",
    });

    expect(result.success).toBe(false);
  });

  it("rejects an invalid phone value", () => {
    const result = createUserSchema.safeParse({
      name: "Test Agent",
      email: "test@example.test",
      phone: "call me",
      role: "AGENT",
      password: "a-long-enough-password",
    });

    expect(result.success).toBe(false);
  });

  it("trims profile names and rejects one character", () => {
    expect(
      updateProfileSchema.safeParse({ name: "  A  ", phone: "+91 98765 43210" })
        .success,
    ).toBe(false);
  });
});

describe("team validation", () => {
  it("accepts a team without a manager", () => {
    const result = createTeamSchema.safeParse({
      name: "Sales E",
      description: "",
      managerId: "",
    });

    expect(result.success).toBe(true);
  });

  it("rejects a malformed manager id", () => {
    const result = createTeamSchema.safeParse({
      name: "Sales E",
      managerId: "not-a-uuid",
    });

    expect(result.success).toBe(false);
  });

  it("requires a valid agent id when adding a member", () => {
    expect(addTeamMemberSchema.safeParse({ userId: "bad" }).success).toBe(false);
    expect(
      addTeamMemberSchema.safeParse({
        userId: "3f0c2b1a-9e6d-4f5a-8b7c-1d2e3f4a5b6c",
      }).success,
    ).toBe(true);
  });
});

describe("session tokens", () => {
  it("hashes deterministically with the configured secret", () => {
    const first = hashSessionToken("token-value");
    const second = hashSessionToken("token-value");

    expect(first).toBe(second);
    expect(first).toHaveLength(64);
  });

  it("produces different hashes for different tokens", () => {
    expect(hashSessionToken("token-a")).not.toBe(hashSessionToken("token-b"));
  });

  it("expires seven days after creation", () => {
    const now = new Date("2026-12-13T00:00:00.000Z");
    const expiry = sessionExpiry(now);

    expect(expiry.getTime() - now.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
