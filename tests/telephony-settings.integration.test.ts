import { randomBytes, randomUUID } from "node:crypto";

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { SETTING_FIELDS } from "@/lib/settings/registry";
import { invalidateSettingsCache } from "@/lib/settings/effective-env";
import { resetRecordingStorageCache } from "@/lib/recordings/s3-storage";
import {
  getTelephonySettingsView,
  setCallingActivation,
  setRecordingActivation,
  testExotelConnection,
  testStorageConnection,
  updateTelephonySettings,
} from "@/lib/services/settings/telephony-settings-service";
import { getOrCreateExotelProvider } from "@/lib/services/telephony";
import type { Role } from "@/lib/roles";

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const maybe = hasTestDatabase ? it : it.skip;
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;

const originalEnv = { ...process.env };
const createdUserIds: string[] = [];
let passwordHash: string;
let providerId: string;

let superAdmin: Actor;
let admin: Actor;
let manager: Actor;
let agent: Actor;

const SECRET_TOKEN = `secret-token-${randomUUID()}`;

function clearTelephonyEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (
      key.startsWith("EXOTEL_") ||
      key.startsWith("RECORDING_") ||
      key.startsWith("TELEPHONY_")
    ) {
      delete process.env[key];
    }
  }
  invalidateSettingsCache();
  resetRecordingStorageCache();
}

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Method-aware mock for the storage probe (write, HEAD, signed GET, delete). */
function okStorageFetch() {
  const state = { deleted: false };
  return vi.fn(async (_url: unknown, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "DELETE") {
      state.deleted = true;
      return new Response(null, { status: 204 });
    }
    if (method === "HEAD") {
      return state.deleted
        ? new Response(null, { status: 404 })
        : new Response(null, { status: 200, headers: { "content-length": "2" } });
    }
    return new Response("ok", {
      status: 200,
      headers: { "content-length": "2" },
    });
  });
}

async function makeUser(name: string, role: Role): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `${name} ${suffix}`,
      email: `${name.toLowerCase()}-${suffix}@settings.test`,
      passwordHash,
      phone: "+919000000010",
      role,
      isActive: true,
    },
  });
  createdUserIds.push(user.id);
  return { id: user.id, role };
}

async function save(values: Record<string, unknown>) {
  return updateTelephonySettings(superAdmin, { values });
}

const CREDENTIALS = {
  accountSid: `sid-${suffix}`,
  apiKey: `key-${suffix}`,
  apiToken: SECRET_TOKEN,
  subdomain: "api.exotel.com",
  callerId: "+911234567890",
  agentFromNumber: "+919876543210",
  webhookUrl: "https://dialer.test/api/telephony/webhooks/exotel",
};

const STORAGE = {
  storageProvider: "s3",
  s3Bucket: `bucket-${suffix}`.toLowerCase(),
  s3Region: "ap-south-1",
  s3AccessKeyId: `access-${suffix}`,
  s3SecretAccessKey: `storage-secret-${randomUUID()}`,
  s3ForcePathStyle: true,
};

async function markHealthCheckOk(): Promise<void> {
  await db.telephonyProvider.update({
    where: { id: providerId },
    data: {
      connectionStatus: "DISCONNECTED",
      lastHealthCheckOk: true,
      lastHealthCheckAt: new Date(),
      lastHealthCheckNote: "Test health check.",
    },
  });
}

beforeAll(async () => {
  if (!hasTestDatabase) return;
  process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  passwordHash = await hashPassword("Settings!Pass2026");
  providerId = (await getOrCreateExotelProvider()).id;

  superAdmin = await makeUser("SetSuper", "SUPER_ADMIN");
  admin = await makeUser("SetAdmin", "ADMIN");
  manager = await makeUser("SetManager", "MANAGER");
  agent = await makeUser("SetAgent", "AGENT");
});

beforeEach(async () => {
  if (!hasTestDatabase) return;
  clearTelephonyEnv();
  await db.telephonySetting.deleteMany({});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  if (!hasTestDatabase) return;
  await db.telephonySetting.deleteMany({});
  await db.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await db.telephonyProvider.update({
    where: { id: providerId },
    data: {
      connectionStatus: "NOT_CONFIGURED",
      lastHealthCheckOk: null,
      lastHealthCheckAt: null,
      lastHealthCheckNote: null,
      isEnabled: false,
    },
  });
  process.env = { ...originalEnv };
});

describe("telephony settings authorization", () => {
  maybe("lets a super admin save operational calling settings", async () => {
    const result = await save({
      callingWindowStartHour: "9",
      callingWindowEndHour: "18",
      maxConcurrentCalls: 10,
      requireAgentPresence: true,
    });
    expect(result.updatedFields).toEqual(
      expect.arrayContaining([
        "callingWindowStartHour",
        "callingWindowEndHour",
        "maxConcurrentCalls",
      ]),
    );

    const view = await getTelephonySettingsView(superAdmin);
    expect(view.calling.callingWindowStartHour).toBe(9);
    expect(view.calling.callingWindowEndHour).toBe(18);
    expect(view.calling.maxConcurrentCalls).toBe(10);
    expect(view.calling.requireAgentPresence).toBe(true);
  });

  maybe("stops an admin from editing credentials or recording settings", async () => {
    await expect(
      updateTelephonySettings(admin, {
        values: { apiToken: "admin-token-value" },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      updateTelephonySettings(admin, {
        values: { retentionDays: 30 },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      updateTelephonySettings(admin, {
        values: { callingWindowStartHour: "9", callingWindowEndHour: "18" },
      }),
    ).resolves.toMatchObject({
      updatedFields: expect.arrayContaining(["callingWindowStartHour"]),
    });
  });

  maybe("denies managers and agents any telephony settings access", async () => {
    await expect(getTelephonySettingsView(manager)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getTelephonySettingsView(agent)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      updateTelephonySettings(manager, {
        values: { maxConcurrentCalls: 5 },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      setRecordingActivation(agent, { enabled: false }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  maybe("rejects unknown fields and invalid window pairs", async () => {
    await expect(save({ notAField: "x" })).rejects.toMatchObject({
      code: "INVALID",
    });
    await expect(
      save({ callingWindowStartHour: "9" }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      save({
        callingWindowStartHour: "10",
        callingWindowEndHour: "10",
      }),
    ).rejects.toMatchObject({ code: "INVALID" });
  });

  maybe("refuses to change environment-managed fields", async () => {
    process.env.EXOTEL_SUBDOMAIN = "api.in.exotel.com";
    invalidateSettingsCache();

    await expect(save({ subdomain: "api.exotel.com" })).rejects.toMatchObject({
      code: "INVALID",
    });

    const view = await getTelephonySettingsView(superAdmin);
    const field = view.fields.find((item) => item.key === "subdomain");
    expect(field?.envLocked).toBe(true);
    expect(field?.editable).toBe(false);
    expect(field?.value).toBe("api.in.exotel.com");
  });
});

describe("secret handling", () => {
  maybe("encrypts secrets and never returns them", async () => {
    await save({ ...CREDENTIALS });

    const row = await db.telephonySetting.findUniqueOrThrow({
      where: { group_key: { group: "EXOTEL", key: "apiToken" } },
    });
    expect(row.isSecret).toBe(true);
    expect(row.value).toBeNull();
    expect(row.encryptedValue).not.toBeNull();
    expect(row.encryptedValue).not.toContain(SECRET_TOKEN);

    const view = await getTelephonySettingsView(superAdmin);
    const tokenField = view.fields.find((field) => field.key === "apiToken");
    expect(tokenField?.hasValue).toBe(true);
    expect(tokenField?.value).toBeNull();
    expect(JSON.stringify(view)).not.toContain(SECRET_TOKEN);
    expect(JSON.stringify(view)).not.toContain(CREDENTIALS.apiKey);
  });

  maybe("writes audit records without secret values", async () => {
    await save({ ...CREDENTIALS });

    const audit = await db.auditLog.findFirst({
      where: { actorId: superAdmin.id, action: "TELEPHONY_SETTINGS_UPDATED" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
    const metadata = JSON.stringify(audit?.metadata ?? {});
    expect(metadata).not.toContain(SECRET_TOKEN);
    expect(metadata).not.toContain(CREDENTIALS.apiKey);
    expect(metadata).toContain("apiToken");
  });

  maybe("voids storage verification when storage changes", async () => {
    await save({ ...STORAGE });
    await db.telephonySetting.upsert({
      where: { group_key: { group: "RECORDING", key: "storageVerifiedAt" } },
      update: { value: new Date().toISOString() },
      create: {
        group: "RECORDING",
        key: "storageVerifiedAt",
        value: new Date().toISOString(),
        isSecret: false,
      },
    });
    invalidateSettingsCache();

    await save({ s3Bucket: `other-${suffix}`.toLowerCase() });
    const row = await db.telephonySetting.findUnique({
      where: { group_key: { group: "RECORDING", key: "storageVerifiedAt" } },
    });
    expect(row?.value ?? null).toBeNull();
  });
});

describe("connection tests with mocks", () => {
  maybe("reports an Exotel test failure without leaking details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { Error: "unauthorized" })),
    );

    const result = await testExotelConnection(superAdmin);
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain("unauthorized");
    expect(result.message.length).toBeGreaterThan(0);

    const provider = await db.telephonyProvider.findUniqueOrThrow({
      where: { id: providerId },
    });
    expect(provider.lastHealthCheckOk).toBe(false);
  });

  maybe("records a successful Exotel connection test", async () => {
    await save({ ...CREDENTIALS });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ Calls: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    const result = await testExotelConnection(superAdmin);
    expect(result.ok).toBe(true);

    const provider = await db.telephonyProvider.findUniqueOrThrow({
      where: { id: providerId },
    });
    expect(provider.lastHealthCheckOk).toBe(true);

    const audit = await db.auditLog.findFirst({
      where: { actorId: superAdmin.id, action: "TELEPHONY_CONNECTION_TESTED" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
  });

  maybe("marks storage verified only after a successful probe", async () => {
    await save({ ...STORAGE });

    vi.stubGlobal("fetch", okStorageFetch());
    const ok = await testStorageConnection(superAdmin);
    expect(ok.ok).toBe(true);

    const firstView = await getTelephonySettingsView(superAdmin);
    expect(firstView.recording.storageVerifiedAt).not.toBeNull();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("denied", { status: 403 })),
    );
    const failed = await testStorageConnection(superAdmin);
    expect(failed.ok).toBe(false);

    const afterFailure = await getTelephonySettingsView(superAdmin);
    expect(afterFailure.recording.storageVerifiedAt).not.toBeNull();
  });
});

describe("activation safety", () => {
  maybe("blocks recording when storage is not configured", async () => {
    await save({
      accountSid: CREDENTIALS.accountSid,
      apiKey: CREDENTIALS.apiKey,
      apiToken: CREDENTIALS.apiToken,
      callerId: CREDENTIALS.callerId,
      agentFromNumber: CREDENTIALS.agentFromNumber,
      webhookUrl: CREDENTIALS.webhookUrl,
      exotelRecordingConfirmed: true,
      complianceApproved: true,
      realTestVerified: true,
    });

    await expect(
      setRecordingActivation(superAdmin, {
        enabled: true,
        confirmation: "ENABLE RECORDING",
      }),
    ).rejects.toMatchObject({ code: "INVALID" });

    const view = await getTelephonySettingsView(superAdmin);
    expect(view.recording.enabled).toBe(false);
  });

  maybe("blocks recording without compliance approval", async () => {
    await save({ ...CREDENTIALS, ...STORAGE });
    vi.stubGlobal("fetch", okStorageFetch());
    expect((await testStorageConnection(superAdmin)).ok).toBe(true);

    await save({
      exotelRecordingConfirmed: true,
      realTestVerified: true,
    });

    await expect(
      setRecordingActivation(superAdmin, {
        enabled: true,
        confirmation: "ENABLE RECORDING",
      }),
    ).rejects.toMatchObject({ code: "INVALID" });

    const view = await getTelephonySettingsView(superAdmin);
    expect(view.recording.enableBlockers.map((blocker) => blocker.code)).toContain(
      "COMPLIANCE_NOT_APPROVED",
    );
  });

  maybe("requires the exact confirmation phrase to enable recording", async () => {
    await expect(
      setRecordingActivation(superAdmin, {
        enabled: true,
        confirmation: "yes",
      }),
    ).rejects.toMatchObject({ code: "INVALID" });
  });

  maybe("enables recording only when every prerequisite passes", async () => {
    await save({
      ...CREDENTIALS,
      ...STORAGE,
      exotelRecordingConfirmed: true,
      complianceApproved: true,
    });
    vi.stubGlobal("fetch", okStorageFetch());
    expect((await testStorageConnection(superAdmin)).ok).toBe(true);
    await save({ realTestVerified: true });

    const result = await setRecordingActivation(superAdmin, {
      enabled: true,
      confirmation: "ENABLE RECORDING",
    });
    expect(result.enabled).toBe(true);

    const view = await getTelephonySettingsView(superAdmin);
    expect(view.recording.enabled).toBe(true);
    expect(view.recording.ready).toBe(true);
  });

  maybe("blocks calling when calling hours are missing", async () => {
    await save({ ...CREDENTIALS });
    await markHealthCheckOk();

    await expect(
      setCallingActivation(superAdmin, {
        mode: "MANUAL",
        enabled: true,
        confirmation: "ENABLE MANUAL CALLING",
      }),
    ).rejects.toMatchObject({ code: "INVALID" });

    const view = await getTelephonySettingsView(superAdmin);
    expect(view.calling.manualEnabled).toBe(false);
    expect(view.calling.enableBlockers.map((blocker) => blocker.code)).toContain(
      "CALLING_HOURS_MISSING",
    );
  });

  maybe("enables manual calling only with every gate satisfied", async () => {
    await save({
      ...CREDENTIALS,
      callingWindowStartHour: "0",
      callingWindowEndHour: "23",
    });
    await markHealthCheckOk();

    await expect(
      setCallingActivation(superAdmin, {
        mode: "MANUAL",
        enabled: true,
        confirmation: "ENABLE MANUAL CALLING",
      }),
    ).resolves.toMatchObject({ enabled: true });

    const view = await getTelephonySettingsView(superAdmin);
    expect(view.calling.manualEnabled).toBe(true);

    await setCallingActivation(superAdmin, {
      mode: "MANUAL",
      enabled: false,
    });
    const disabled = await getTelephonySettingsView(superAdmin);
    expect(disabled.calling.manualEnabled).toBe(false);
  });

  maybe("does not enable progressive calling without a verified account", async () => {
    await save({
      ...CREDENTIALS,
      callingWindowStartHour: "0",
      callingWindowEndHour: "23",
    });
    await markHealthCheckOk();

    await expect(
      setCallingActivation(superAdmin, {
        mode: "PROGRESSIVE",
        enabled: true,
        confirmation: "ENABLE PROGRESSIVE CALLING",
      }),
    ).rejects.toMatchObject({ code: "INVALID" });

    const view = await getTelephonySettingsView(superAdmin);
    expect(view.calling.progressiveEnabled).toBe(false);
  });
});

describe("registry integrity", () => {
  it("has unique keys and a permission per field", () => {
    const keys = SETTING_FIELDS.map((field) => field.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const field of SETTING_FIELDS) {
      expect(field.editPermission).toMatch(/^telephony\./);
    }
  });
});
