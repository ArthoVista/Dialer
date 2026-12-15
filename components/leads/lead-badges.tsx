import { StatusBadge } from "@/components/shared/status-badge";
import {
  LEAD_PRIORITY_LABELS,
  LEAD_PRIORITY_TONES,
  LEAD_STATUS_LABELS,
  LEAD_STATUS_TONES,
} from "@/lib/leads/constants";
import type {
  LeadPriority,
  LeadStatus,
} from "@/lib/generated/prisma/enums";

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  return (
    <StatusBadge tone={LEAD_STATUS_TONES[status]}>
      {LEAD_STATUS_LABELS[status]}
    </StatusBadge>
  );
}

export function LeadPriorityBadge({ priority }: { priority: LeadPriority }) {
  return (
    <StatusBadge tone={LEAD_PRIORITY_TONES[priority]} showDot={false}>
      {LEAD_PRIORITY_LABELS[priority]}
    </StatusBadge>
  );
}
