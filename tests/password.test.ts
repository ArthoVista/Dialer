import { describe, expect, it } from "vitest";

import {
  hashPassword,
  verifyAgainstDummyPassword,
  verifyPassword,
} from "@/lib/auth/password";

describe("Argon2id password hashing", () => {
  it("hashes a password and verifies it", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");

    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain("correct-horse-battery-staple");
    expect(await verifyPassword(hash, "correct-horse-battery-staple")).toBe(true);
  });

  it("rejects the wrong password", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");

    expect(await verifyPassword(hash, "wrong-password")).toBe(false);
  });

  it("uses a different salt for every hash", async () => {
    const first = await hashPassword("same-password-value");
    const second = await hashPassword("same-password-value");

    expect(first).not.toBe(second);
  });

  it("returns false for malformed stored hashes", async () => {
    expect(await verifyPassword("not-a-hash", "anything")).toBe(false);
  });

  it("always fails the unknown-account timing check", async () => {
    expect(await verifyAgainstDummyPassword("anything-at-all")).toBe(false);
  });
});
