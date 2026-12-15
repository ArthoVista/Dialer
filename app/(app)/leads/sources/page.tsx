import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { SourceManager } from "@/components/leads/source-manager";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { listLeadSources } from "@/lib/services/leads";

export const metadata: Metadata = { title: "Lead sources" };

export default async function LeadSourcesPage() {
  const actor = await requireUser();

  if (!can(actor.role, "leads.manageSources")) redirect("/leads");

  const sources = await listLeadSources(actor);

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/leads"><ArrowLeft aria-hidden="true" />All leads</Link>
        </Button>
        <PageHeader title="Lead sources" description="Configure the channels that create leads. Inactive sources remain on existing records." />
      </div>
      <Panel title="Sources" description={`${sources.length} configured source${sources.length === 1 ? "" : "s"}`} bodyClassName="divide-y divide-border/80">
        <SourceManager sources={sources} />
      </Panel>
    </div>
  );
}
