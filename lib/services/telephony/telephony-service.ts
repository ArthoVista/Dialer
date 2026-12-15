import { requirePermission } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getTelephonyProvider } from "@/lib/telephony/provider";
import { buildExotelStatusCallbackUrl } from "@/lib/telephony/exotel/callbacks";
import { getExotelConfigStatus } from "@/lib/telephony/exotel/config";
import { getEffectiveEnv } from "@/lib/settings/effective-env";
import { ProviderError } from "@/lib/telephony/exotel/errors";

export interface TelephonyStatusView {
  provider: "EXOTEL";
  configured: boolean;
  missingVariables: string[];
  subdomain: string;
  callerIdConfigured: boolean;
  webhookSecretConfigured: boolean;
  webhookUrlConfigured: boolean;
  testCallEnabled: boolean;
  testNumberConfigured: boolean;
  agentFromConfigured: boolean;
  connectionStatus: string;
  lastHealthCheckAt: Date | null;
  lastHealthCheckOk: boolean | null;
  lastHealthCheckNote: string | null;
  recentWebhookEvents: number;
  recentFailedWebhooks: number;
  testCallsTotal: number;
}

export async function getOrCreateExotelProvider() {
  return db.telephonyProvider.upsert({
    where: { name: "EXOTEL" },
    update: {},
    create: {
      name: "EXOTEL",
      isEnabled: false,
      connectionStatus: "NOT_CONFIGURED",
    },
  });
}

export async function getTelephonyStatus(
  actor: Actor,
): Promise<TelephonyStatusView> {
  requirePermission(actor, "telephony.view");

  const config = getExotelConfigStatus(await getEffectiveEnv());
  const provider = await getOrCreateExotelProvider();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [recentWebhookEvents, recentFailedWebhooks, testCallsTotal] =
    await Promise.all([
      db.telephonyWebhookEvent.count({
        where: { providerId: provider.id, receivedAt: { gte: since } },
      }),
      db.telephonyWebhookEvent.count({
        where: {
          providerId: provider.id,
          receivedAt: { gte: since },
          status: "FAILED",
        },
      }),
      db.telephonyCall.count({
        where: { providerId: provider.id, isTestCall: true },
      }),
    ]);

  return {
    provider: "EXOTEL",
    configured: config.configured,
    missingVariables: config.missing,
    subdomain: config.subdomain,
    callerIdConfigured: config.callerIdConfigured,
    webhookSecretConfigured: config.webhookSecretConfigured,
    webhookUrlConfigured: config.webhookUrlConfigured,
    testCallEnabled: config.testCallEnabled,
    testNumberConfigured: config.testNumberConfigured,
    agentFromConfigured: config.agentFromConfigured,
    connectionStatus: provider.connectionStatus,
    lastHealthCheckAt: provider.lastHealthCheckAt,
    lastHealthCheckOk: provider.lastHealthCheckOk,
    lastHealthCheckNote: provider.lastHealthCheckNote,
    recentWebhookEvents,
    recentFailedWebhooks,
    testCallsTotal,
  };
}

export interface HealthCheckResult {
  ok: boolean;
  status: string;
  message: string;
  checkedAt: Date;
}

export async function runHealthCheck(
  actor: Actor,
  ipAddress?: string | null,
): Promise<HealthCheckResult> {
  requirePermission(actor, "telephony.manage");

  const provider = await getOrCreateExotelProvider();
  const adapter = getTelephonyProvider();
  const result = await adapter.healthCheck();
  const checkedAt = new Date();

  await db.telephonyProvider.update({
    where: { id: provider.id },
    data: {
      connectionStatus: result.status,
      isEnabled: result.ok,
      lastHealthCheckAt: checkedAt,
      lastHealthCheckOk: result.ok,
      lastHealthCheckNote: result.message.slice(0, 300),
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "TELEPHONY_HEALTH_CHECKED",
    entityType: "telephony_provider",
    entityId: provider.id,
    metadata: { ok: result.ok, status: result.status },
    ipAddress: ipAddress ?? null,
  });

  return { ok: result.ok, status: result.status, message: result.message, checkedAt };
}

export interface TestCallResult {
  callId: string;
  status: string;
  message: string;
}

/**
 * Controlled POC test call. Guards (all server-side):
 * - telephony.testCall permission
 * - EXOTEL_TEST_CALL_ENABLED=true
 * - credentials configured
 * - EXOTEL_CALLER_ID and EXOTEL_AGENT_FROM_NUMBER set
 * - destination must equal the verified EXOTEL_TEST_NUMBER
 * Never dials CRM leads or campaigns; never bulk.
 */
export async function requestTestCall(
  actor: Actor,
  destination: string,
  ipAddress?: string | null,
): Promise<TestCallResult> {
  requirePermission(actor, "telephony.testCall");

  const env = await getEffectiveEnv();
  const config = getExotelConfigStatus(env);
  const provider = await getOrCreateExotelProvider();

  const fail = async (message: string): Promise<never> => {
    await recordAudit({
      actorId: actor.id,
      action: "TELEPHONY_TEST_CALL_FAILED",
      entityType: "telephony_provider",
      entityId: provider.id,
      metadata: { reason: message.slice(0, 200) },
      ipAddress: ipAddress ?? null,
    });
    throw new AppError("INVALID", message);
  };

  if (!config.configured) {
    return fail(
      "Exotel credentials are not configured. Set EXOTEL_API_KEY, EXOTEL_API_TOKEN and EXOTEL_ACCOUNT_SID on the server.",
    );
  }
  if (!config.testCallEnabled) {
    return fail("Test calls are disabled. Set EXOTEL_TEST_CALL_ENABLED=true after account verification.");
  }
  if (!config.callerIdConfigured) {
    return fail("EXOTEL_CALLER_ID is not set. Add the owned ExoPhone number on the server.");
  }
  if (!config.agentFromConfigured) {
    return fail("EXOTEL_AGENT_FROM_NUMBER is not set. Add the agent phone number used for the test.");
  }
  if (!config.testNumberConfigured) {
    return fail("EXOTEL_TEST_NUMBER is not set. Configure one verified test number.");
  }

  const testNumber = env.EXOTEL_TEST_NUMBER?.trim();
  if (!testNumber || destination.trim() !== testNumber) {
    return fail("The destination must be the configured verified test number.");
  }

  const callerId = env.EXOTEL_CALLER_ID?.trim();
  const fromNumber = env.EXOTEL_AGENT_FROM_NUMBER?.trim();
  if (!callerId || !fromNumber) {
    return fail("Test call configuration is incomplete on the server.");
  }

  const callbackUrl = buildExotelStatusCallbackUrl(env);

  const call = await db.telephonyCall.create({
    data: {
      providerId: provider.id,
      initiatedById: actor.id,
      direction: "OUTBOUND",
      status: "INITIATED",
      isTestCall: true,
      startedAt: new Date(),
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "TELEPHONY_TEST_CALL_REQUESTED",
    entityType: "telephony_call",
    entityId: call.id,
    metadata: { isTestCall: true },
    ipAddress: ipAddress ?? null,
  });

  try {
    const initiated = await getTelephonyProvider().initiateCall({
      from: fromNumber,
      to: testNumber,
      callerId,
      record: true,
      statusCallbackUrl: callbackUrl ?? undefined,
      customField: `portal-test-${call.id.slice(0, 24)}`,
    });

    await db.telephonyCall.update({
      where: { id: call.id },
      data: {
        providerCallId: initiated.providerCallId,
        status: initiated.status,
      },
    });

    return {
      callId: call.id,
      status: initiated.status,
      message:
        "Exotel accepted the test call request. Final status arrives by status callback.",
    };
  } catch (error) {
    const reason =
      error instanceof ProviderError
        ? error.message
        : "The test call could not be placed.";
    await db.telephonyCall.update({
      where: { id: call.id },
      data: {
        status: "FAILED",
        endedAt: new Date(),
        failureReason: reason.slice(0, 300),
      },
    });
    await recordAudit({
      actorId: actor.id,
      action: "TELEPHONY_TEST_CALL_FAILED",
      entityType: "telephony_call",
      entityId: call.id,
      metadata: { reason: reason.slice(0, 200) },
      ipAddress: ipAddress ?? null,
    });
    throw new AppError("INVALID", reason);
  }
}
