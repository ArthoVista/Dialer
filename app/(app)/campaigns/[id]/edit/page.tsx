import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CampaignEditForm } from "@/components/campaigns/campaign-edit-form";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import { getCampaignDetail } from "@/lib/services/campaigns";

export const metadata: Metadata = { title: "Edit campaign" };

export default async function EditCampaignPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireUser();
  const { id } = await params;

  if (!can(actor.role, "campaigns.edit")) {
    notFound();
  }

  let detail;
  try {
    detail = await getCampaignDetail(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const campaign = detail;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Edit ${campaign.name}`}
        description={`${campaign.campaignCode} · Rules, schedule, leads and assignments are managed on the campaign detail page.`}
      />
      <Panel title="Campaign details" description="Changing the code checks for duplicates.">
        <CampaignEditForm
          campaign={{
            id: campaign.id,
            name: campaign.name,
            campaignCode: campaign.campaignCode,
            description: campaign.description ?? "",
            objective: campaign.objective ?? "",
            campaignType: campaign.campaignType,
            priority: campaign.priority,
            startDate: campaign.startDate ? campaign.startDate.toISOString().slice(0, 10) : "",
            endDate: campaign.endDate ? campaign.endDate.toISOString().slice(0, 10) : "",
            timezone: campaign.timezone,
          }}
        />
      </Panel>
    </div>
  );
}
