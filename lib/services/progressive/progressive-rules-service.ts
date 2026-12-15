import type {
  CallDisposition,
  CampaignLeadStatus,
} from "@/lib/generated/prisma/enums";
import { normalizePhone } from "@/lib/leads/phone";

export const DIALING_MODES = ["MANUAL", "PROGRESSIVE"] as const;
export type DialingMode = (typeof DIALING_MODES)[number];

export const SELECTION_STRATEGIES = [
  "FIFO",
  "OLDEST_FIRST",
  "NEWEST_FIRST",
  "PRIORITY_FIRST",
] as const;
export type SelectionStrategy = (typeof SELECTION_STRATEGIES)[number];

export interface ProgressiveRuleView {
  maxAttempts: number;
  retryIntervalMinutes: number;
  dialingMode: string;
  selectionStrategy: string;
  delayAfterCallSeconds: number;
  maxConsecutiveAttempts: number;
  dailyAttemptLimitPerLead: number | null;
  allowAgentPause: boolean;
  requireTelephonyReady: boolean;
  respectDoNotCall: boolean;
}

export interface EligibilityInput {
  campaignLeadStatus: CampaignLeadStatus;
  isActive: boolean;
  leadDeleted: boolean;
  leadStatus: string;
  phone: string;
  attemptsCount: number;
  lastAttemptAt: Date | null;
  nextFollowUpAt: Date | null;
  attemptsToday: number;
}

export function isIndianMobile(raw: string): boolean {
  const n = normalizePhone(raw);
  return n.ok && n.normalized.startsWith("91") && n.normalized.length === 12;
}

/** Pure eligibility check shared by selection and tests. Never retries DND. */
export function isLeadEligibleForAttempt(
  input: EligibilityInput,
  rule: ProgressiveRuleView,
  now: Date,
): boolean {
  if (!input.isActive || input.leadDeleted) return false;
  if (input.campaignLeadStatus !== "QUEUED" && input.campaignLeadStatus !== "IN_PROGRESS") {
    return false;
  }
  if (rule.respectDoNotCall && input.leadStatus === "DND") return false;
  if (!isIndianMobile(input.phone)) return false;
  if (input.attemptsCount >= rule.maxAttempts) return false;
  if (
    rule.dailyAttemptLimitPerLead != null &&
    input.attemptsToday >= rule.dailyAttemptLimitPerLead
  ) {
    return false;
  }
  if (input.nextFollowUpAt && input.nextFollowUpAt > now) return false;
  if (input.lastAttemptAt) {
    const waitMs = rule.retryIntervalMinutes * 60_000;
    if (now.getTime() - input.lastAttemptAt.getTime() < waitMs) return false;
  }
  return true;
}

/**
 * When (if ever) a lead may be attempted again after an outcome.
 * WRONG_NUMBER / NOT_INTERESTED / CONVERTED: never (null).
 * CALLBACK_REQUESTED: at the follow-up time.
 * NO_ANSWER / BUSY / NOT_REACHABLE / INTERESTED / OTHER: after the retry interval.
 */
export function computeNextEligibleAt(
  disposition: CallDisposition | null,
  rule: ProgressiveRuleView,
  now: Date,
  callbackAt: Date | null,
): Date | null {
  switch (disposition) {
    case "WRONG_NUMBER":
    case "NOT_INTERESTED":
    case "CONVERTED":
      return null;
    case "CALLBACK_REQUESTED":
      return callbackAt ?? new Date(now.getTime() + rule.retryIntervalMinutes * 60_000);
    default:
      return new Date(now.getTime() + rule.retryIntervalMinutes * 60_000);
  }
}

export function campaignLeadStatusAfterDisposition(
  disposition: CallDisposition,
): CampaignLeadStatus {
  switch (disposition) {
    case "CONVERTED":
    case "NOT_INTERESTED":
      return "COMPLETED";
    case "WRONG_NUMBER":
      return "EXCLUDED";
    default:
      return "QUEUED";
  }
}

export interface ProgressiveConfigInput {
  dialingMode: string;
  selectionStrategy: string;
  maxAttempts: number;
  retryIntervalMinutes: number;
  delayAfterCallSeconds: number;
  maxConsecutiveAttempts: number;
  dailyAttemptLimitPerLead: number | null;
  allowAgentPause: boolean;
  requireTelephonyReady: boolean;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** Server-side bounds. Strategy ROUND_ROBIN is not supported (no rotation state). */
export function validateProgressiveConfig(input: ProgressiveConfigInput): ProgressiveConfigInput {
  const dialingMode = DIALING_MODES.includes(input.dialingMode as DialingMode)
    ? input.dialingMode
    : "MANUAL";
  const selectionStrategy = SELECTION_STRATEGIES.includes(
    input.selectionStrategy as SelectionStrategy,
  )
    ? input.selectionStrategy
    : "FIFO";
  return {
    dialingMode,
    selectionStrategy,
    maxAttempts: clampInt(input.maxAttempts, 1, 20),
    retryIntervalMinutes: clampInt(input.retryIntervalMinutes, 1, 10080),
    delayAfterCallSeconds: clampInt(input.delayAfterCallSeconds, 0, 3600),
    maxConsecutiveAttempts: clampInt(input.maxConsecutiveAttempts, 1, 100),
    dailyAttemptLimitPerLead:
      input.dailyAttemptLimitPerLead == null
        ? null
        : clampInt(input.dailyAttemptLimitPerLead, 1, 50),
    allowAgentPause: Boolean(input.allowAgentPause),
    requireTelephonyReady: Boolean(input.requireTelephonyReady),
  };
}
