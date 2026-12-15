import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { LeadForm } from "@/components/leads/lead-form";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import {
  getLeadAssignmentOptions,
  listActiveLeadSources,
  listActiveLeadTags,
} from "@/lib/services/leads";

export const metadata: Metadata = { title: "Add lead" };

export default async function NewLeadPage() {
  const actor = await requireUser();

  if (!can(actor.role, "leads.create")) {
    redirect("/leads");
  }

  const canAssign = can(actor.role, "leads.assign");
  const [sources, tags, assignment] = await Promise.all([
    listActiveLeadSources(),
    listActiveLeadTags(),
    canAssign
      ? getLeadAssignmentOptions(actor)
      : Promise.resolve({ teams: [], agents: [] }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/leads"><ArrowLeft aria-hidden="true" />All leads</Link>
        </Button>
        <PageHeader
          title="Add lead"
          description="Create one lead with duplicate review. Imported lists belong in the import workflow."
        />
      </div>
      <LeadForm
        mode="create"
        sources={sources}
        tags={tags}
        teams={assignment.teams}
        agents={assignment.agents}
        canAssign={canAssign}
        canEditContact
      />
    </div>
  );
}
