import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { TagManager } from "@/components/leads/tag-manager";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { listLeadTags } from "@/lib/services/leads";

export const metadata: Metadata = { title: "Lead tags" };

export default async function LeadTagsPage() {
  const actor = await requireUser();

  if (!can(actor.role, "leads.manageTags")) redirect("/leads");

  const tags = await listLeadTags(actor);

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/leads"><ArrowLeft aria-hidden="true" />All leads</Link>
        </Button>
        <PageHeader title="Lead tags" description="Reusable labels for qualification and follow-up. Tags do not change lead ownership." />
      </div>
      <Panel title="Tags" description={`${tags.length} configured tag${tags.length === 1 ? "" : "s"}`} bodyClassName="divide-y divide-border/80">
        <TagManager tags={tags} />
      </Panel>
    </div>
  );
}
