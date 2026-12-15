import { randomBytes } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";

import {
  decryptSecret,
  encryptSecret,
  isSettingsEncryptionConfigured,
  SettingsCryptoError,
} from "@/lib/settings/crypto";
import {
  computeCallingBlockers,
  computeRecordingBlockers,
} from "@/lib/services/settings/telephony-settings-service";
import {
  getSettingField,
  isEnvLocked,
  readEnvValue,
} from "@/lib/settings/registry";
import { resolveFieldValue } from "@/lib/settings/effective-env";
import { validateSettingChanges } from "@/lib/settings/validation";

const originalKey = process.env.SETTINGS_ENCRYPTION_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
  else process.env.SETTINGS_ENCRYPTION_KEY = originalKey;
});

function withKey(): void {
  process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
}

describe("settings secret encryption", () => {
  it("round-trips a secret without storing plaintext", () => {
    withKey();
    const secret = "exotel-token-123456789";
    const payload = encryptSecret(secret);
    expect(payload).not.toContain(secret);
    expect(payload.startsWith("v1.")).toBe(true);
    expect(decryptSecret(payload)).toBe(secret);
  });

  it("produces a different ciphertext for the same plaintext", () => {
    withKey();
    expect(encryptSecret("same-value")).not.toBe(encryptSecret("same-value"));
  });

  it("rejects a tampered payload", () => {
    withKey();
    const payload = encryptSecret("secret-value");
    const parts = payload.split(".");
    const tampered = [parts[0], parts[1], parts[2], "AAAA"].join(".");
    expect(() => decryptSecret(tampered)).toThrow(SettingsCryptoError);
  });

  it("refuses to encrypt or decrypt without a valid key", () => {
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    expect(isSettingsEncryptionConfigured()).toBe(false);
    expect(() => encryptSecret("value")).toThrow(SettingsCryptoError);

    process.env.SETTINGS_ENCRYPTION_KEY = "too-short";
    expect(isSettingsEncryptionConfigured()).toBe(false);
    expect(() => encryptSecret("value")).toThrow(SettingsCryptoError);
  });

  it("accepts a 64 character hex key", () => {
    process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    expect(isSettingsEncryptionConfigured()).toBe(true);
    expect(decryptSecret(encryptSecret("hex-key"))).toBe("hex-key");
  });
});

describe("settings validation", () => {
  it("normalizes booleans, integers and optional hours", () => {
    const result = validateSettingChanges({
      values: {
        manualCallingEnabled: true,
        maxConcurrentCalls: "15",
        callingWindowStartHour: "9",
        callingWindowEndHour: 18,
        s3ForcePathStyle: "false",
      },
    });
    expect(result.ok).toBe(true);
    expect(result.changes).toMatchObject({
      manualCallingEnabled: "true",
      maxConcurrentCalls: "15",
      callingWindowStartHour: "9",
      callingWindowEndHour: "18",
      s3ForcePathStyle: "false",
    });
  });

  it("treats an empty secret as no change", () => {
    const result = validateSettingChanges({ values: { apiToken: "" } });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("No configuration changes");
  });

  it("rejects unknown fields, bad enums and out-of-range hours", () => {
    expect(validateSettingChanges({ values: { notAField: "x" } }).ok).toBe(false);
    expect(
      validateSettingChanges({ values: { subdomain: "evil.example.com" } }).ok,
    ).toBe(false);
    expect(
      validateSettingChanges({ values: { callingWindowStartHour: 24 } }).ok,
    ).toBe(false);
    expect(
      validateSettingChanges({ values: { callerId: "12345" } }).ok,
    ).toBe(false);
    expect(
      validateSettingChanges({ values: { webhookUrl: "http://insecure.test" } }).ok,
    ).toBe(false);
  });

  it("rejects the fixed storage verification field", () => {
    const result = validateSettingChanges({
      values: { storageVerifiedAt: new Date().toISOString() },
    });
    expect(result.ok).toBe(false);
  });
});

describe("environment precedence", () => {
  it("locks a field when its environment variable is set", () => {
    const field = getSettingField("accountSid")!;
    const env = (values: Record<string, string>): NodeJS.ProcessEnv =>
      values as unknown as NodeJS.ProcessEnv;
    expect(isEnvLocked(field, env({ EXOTEL_ACCOUNT_SID: "env-sid" }))).toBe(true);
    expect(isEnvLocked(field, env({ EXOTEL_ACCOUNT_SID: "" }))).toBe(false);
    expect(isEnvLocked(field, env({}))).toBe(false);
    expect(
      readEnvValue(env({ EXOTEL_ACCOUNT_SID: "  env-sid  " }), field.envName),
    ).toBe("env-sid");
  });

  it("resolves environment before database before default", () => {
    const subdomain = getSettingField("subdomain")!;
    const stored = new Map<string, string | null>([["subdomain", "api.in.exotel.com"]]);
    const env = (values: Record<string, string>): NodeJS.ProcessEnv =>
      values as unknown as NodeJS.ProcessEnv;

    expect(
      resolveFieldValue(
        subdomain,
        stored,
        env({ EXOTEL_SUBDOMAIN: "api.exotel.com" }),
      ),
    ).toEqual({ value: "api.exotel.com", source: "ENV" });

    expect(resolveFieldValue(subdomain, stored, env({}))).toEqual({
      value: "api.in.exotel.com",
      source: "DATABASE",
    });

    expect(resolveFieldValue(subdomain, new Map(), env({}))).toEqual({
      value: "api.exotel.com",
      source: "DEFAULT",
    });
  });
});

describe("activation prerequisites", () => {
  it("blocks recording until every prerequisite passes", () => {
    const blockers = computeRecordingBlockers({
      exotelConfigured: false,
      exotelRecordingConfirmed: false,
      storageConfigured: false,
      storageVerifiedAt: null,
      complianceApproved: false,
      realTestVerified: false,
      encryptionConfigured: false,
    });
    expect(blockers.map((blocker) => blocker.code)).toEqual(
      expect.arrayContaining([
        "EXOTEL_NOT_CONFIGURED",
        "EXOTEL_RECORDING_UNCONFIRMED",
        "STORAGE_NOT_CONFIGURED",
        "COMPLIANCE_NOT_APPROVED",
        "REAL_TEST_NOT_VERIFIED",
        "ENCRYPTION_KEY_MISSING",
      ]),
    );
  });

  it("blocks storage activation when storage exists but is unverified", () => {
    const blockers = computeRecordingBlockers({
      exotelConfigured: true,
      exotelRecordingConfirmed: true,
      storageConfigured: true,
      storageVerifiedAt: null,
      complianceApproved: true,
      realTestVerified: true,
      encryptionConfigured: true,
    });
    expect(blockers.map((blocker) => blocker.code)).toEqual([
      "STORAGE_NOT_VERIFIED",
    ]);
  });

  it("blocks calling when calling hours are missing", () => {
    const blockers = computeCallingBlockers({
      manual: true,
      exotelConfigured: true,
      callerIdConfigured: true,
      agentFromConfigured: true,
      webhookConfigured: true,
      windowStartHour: null,
      windowEndHour: null,
      healthCheckOk: true,
    });
    expect(blockers.map((blocker) => blocker.code)).toEqual([
      "CALLING_HOURS_MISSING",
    ]);
  });
});
