import type {
  LeadPriority,
  LeadStatus,
} from "@/lib/generated/prisma/enums";
import type { StatusTone } from "@/components/shared/status-badge";

export const LEAD_STATUSES: LeadStatus[] = [
  "NEW",
  "CONTACTED",
  "INTERESTED",
  "NOT_INTERESTED",
  "CALLBACK",
  "FOLLOW_UP",
  "CONVERTED",
  "LOST",
  "DND",
];

export const LEAD_PRIORITIES: LeadPriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not interested",
  CALLBACK: "Callback",
  FOLLOW_UP: "Follow-up",
  CONVERTED: "Converted",
  LOST: "Lost",
  DND: "DND",
};

export const LEAD_STATUS_TONES: Record<LeadStatus, StatusTone> = {
  NEW: "info",
  CONTACTED: "neutral",
  INTERESTED: "accent",
  NOT_INTERESTED: "warning",
  CALLBACK: "warning",
  FOLLOW_UP: "warning",
  CONVERTED: "success",
  LOST: "danger",
  DND: "danger",
};

export const LEAD_PRIORITY_LABELS: Record<LeadPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

export const LEAD_PRIORITY_TONES: Record<LeadPriority, StatusTone> = {
  LOW: "neutral",
  MEDIUM: "info",
  HIGH: "warning",
  URGENT: "danger",
};

/** Agents can progress a lead but cannot close it or mark it final. */
export const AGENT_ALLOWED_STATUSES: LeadStatus[] = [
  "NEW",
  "CONTACTED",
  "INTERESTED",
  "NOT_INTERESTED",
  "CALLBACK",
  "FOLLOW_UP",
  "DND",
];

export const LEAD_ACTIVITY_LABELS: Record<string, string> = {
  CREATED: "Lead created",
  UPDATED: "Lead updated",
  STATUS_CHANGED: "Status changed",
  PRIORITY_CHANGED: "Priority changed",
  ASSIGNED: "Lead assigned",
  REASSIGNED: "Lead reassigned",
  TAG_ADDED: "Tag added",
  TAG_REMOVED: "Tag removed",
  NOTE_ADDED: "Note added",
  FOLLOW_UP_UPDATED: "Follow-up updated",
  ARCHIVED: "Lead archived",
  RESTORED: "Lead restored",
  IMPORTED: "Lead imported",
};
