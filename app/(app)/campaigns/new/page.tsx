import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CampaignWizard } from "@/components/campaigns/campaign-wizard";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getCampaignWizardOptions } from "@/lib/services/campaigns";

export const metadata: Metadata = { title: "Create campaign" };

export const dynamic = "force-dynamic";

export default async function NewCampaignPage() {
  const actor = await requireUser();

  if (!can(actor.role, "campaigns.create")) {
    notFound();
  }

  const options = await getCampaignWizardOptions(actor);

  const [sources, tags] = await Promise.all([
    db.leadSource.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.leadTag.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  // eslint-disable-next-line react-hooks/purity -- server component, suggested code only
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  const suggestedCode = `CMP-${stamp}-${random}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Create campaign"
        description="Configure campaign details, leads, teams, agents, rules and schedule. No calls or dialing are started."
      />
      <Panel title="New campaign" description="Six steps. You can save as draft at the end.">
        <div className="px-5 py-5">
          <CampaignWizard
            teams={options.teams}
            agents={options.agents}
            sources={sources}
            tags={tags}
            suggestedCode={suggestedCode}
          />
        </div>
      </Panel>
    </div>
  );
}
