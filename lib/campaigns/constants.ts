import type {
  CampaignLeadStatus,
  CampaignPriority,
  CampaignStatus,
  CampaignType,
  LeadPriority,
  LeadPriorityMode,
} from "@/lib/generated/prisma/enums";
import type { StatusTone } from "@/components/shared/status-badge";

export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export const CAMPAIGN_TYPES: CampaignType[] = [
  "INBOUND",
  "OUTBOUND",
  "CALLBACK",
  "FOLLOW_UP",
  "CUSTOM",
];

export const CAMPAIGN_STATUSES: CampaignStatus[] = [
  "DRAFT",
  "SCHEDULED",
  "ACTIVE",
  "PAUSED",
  "COMPLETED",
  "ARCHIVED",
];

export const CAMPAIGN_PRIORITIES: CampaignPriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
];

export const CAMPAIGN_LEAD_STATUSES: CampaignLeadStatus[] = [
  "QUEUED",
  "IN_PROGRESS",
  "COMPLETED",
  "SKIPPED",
  "EXCLUDED",
];

export const LEAD_PRIORITY_MODES: LeadPriorityMode[] = [
  "FIFO",
  "PRIORITY_FIRST",
  "RECENT_FIRST",
];

export const CAMPAIGN_TYPE_LABELS: Record<CampaignType, string> = {
  INBOUND: "Inbound",
  OUTBOUND: "Outbound",
  CALLBACK: "Callback",
  FOLLOW_UP: "Follow-up",
  CUSTOM: "Custom",
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  ACTIVE: "Active",
  PAUSED: "Paused",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};

export const CAMPAIGN_STATUS_TONES: Record<CampaignStatus, StatusTone> = {
  DRAFT: "neutral",
  SCHEDULED: "info",
  ACTIVE: "success",
  PAUSED: "warning",
  COMPLETED: "accent",
  ARCHIVED: "neutral",
};

export const CAMPAIGN_PRIORITY_LABELS: Record<CampaignPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

export const CAMPAIGN_PRIORITY_TONES: Record<CampaignPriority, StatusTone> = {
  LOW: "neutral",
  MEDIUM: "info",
  HIGH: "warning",
  URGENT: "danger",
};

export const CAMPAIGN_LEAD_STATUS_LABELS: Record<CampaignLeadStatus, string> = {
  QUEUED: "Queued",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  SKIPPED: "Skipped",
  EXCLUDED: "Excluded",
};

export const CAMPAIGN_LEAD_STATUS_TONES: Record<CampaignLeadStatus, StatusTone> = {
  QUEUED: "info",
  IN_PROGRESS: "accent",
  COMPLETED: "success",
  SKIPPED: "warning",
  EXCLUDED: "danger",
};

export const LEAD_PRIORITY_MODE_LABELS: Record<LeadPriorityMode, string> = {
  FIFO: "FIFO — first added, first worked",
  PRIORITY_FIRST: "Priority first — urgent leads first",
  RECENT_FIRST: "Recent first — newest leads first",
};

export type { LeadPriority };

/** Mon=0 … Sun=6 for CampaignSchedule.dayOfWeek. */
export const DAY_LABELS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const ALLOWED_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  DRAFT: ["SCHEDULED", "ACTIVE"],
  SCHEDULED: ["ACTIVE", "PAUSED"],
  ACTIVE: ["PAUSED", "COMPLETED"],
  PAUSED: ["ACTIVE", "COMPLETED"],
  COMPLETED: ["ARCHIVED"],
  ARCHIVED: [],
};

export function canTransition(
  from: CampaignStatus,
  to: CampaignStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
