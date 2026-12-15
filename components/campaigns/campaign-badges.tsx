import { StatusBadge } from "@/components/shared/status-badge";
import {
  CAMPAIGN_LEAD_STATUS_LABELS,
  CAMPAIGN_LEAD_STATUS_TONES,
  CAMPAIGN_PRIORITY_LABELS,
  CAMPAIGN_PRIORITY_TONES,
  CAMPAIGN_STATUS_LABELS,
  CAMPAIGN_STATUS_TONES,
} from "@/lib/campaigns/constants";
import type {
  CampaignLeadStatus,
  CampaignPriority,
  CampaignStatus,
} from "@/lib/generated/prisma/enums";

function Status({ status }: { status: CampaignStatus }) {
  return (
    <StatusBadge tone={CAMPAIGN_STATUS_TONES[status]}>
      {CAMPAIGN_STATUS_LABELS[status]}
    </StatusBadge>
  );
}

function Priority({ priority }: { priority: CampaignPriority }) {
  return (
    <StatusBadge tone={CAMPAIGN_PRIORITY_TONES[priority]}>
      {CAMPAIGN_PRIORITY_LABELS[priority]}
    </StatusBadge>
  );
}

function LeadStatus({ status }: { status: CampaignLeadStatus }) {
  return (
    <StatusBadge tone={CAMPAIGN_LEAD_STATUS_TONES[status]}>
      {CAMPAIGN_LEAD_STATUS_LABELS[status]}
    </StatusBadge>
  );
}

export const CampaignBadges = { Status, Priority, LeadStatus };
