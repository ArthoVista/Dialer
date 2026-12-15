import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { LeadForm } from "@/components/leads/lead-form";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import {
  getLeadAssignmentOptions,
  getLeadDetail,
  listActiveLeadSources,
  listActiveLeadTags,
} from "@/lib/services/leads";

export const metadata: Metadata = { title: "Edit lead" };

export default async function EditLeadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireUser();
  const { id } = await params;

  if (!can(actor.role, "leads.edit") && !can(actor.role, "leads.editAssigned")) {
    redirect(`/leads/${id}`);
  }

  let lead;

  try {
    lead = await getLeadDetail(actor, id);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  if (lead.deletedAt) {
    redirect(`/leads/${id}`);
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
          <Link href={`/leads/${id}`}><ArrowLeft aria-hidden="true" />Back to lead</Link>
        </Button>
        <PageHeader
          title={`Edit ${lead.fullName}`}
          description={`${lead.leadNumber} · ${lead.source.name}`}
        />
      </div>
      <LeadForm
        mode="edit"
        sources={sources}
        tags={tags}
        teams={assignment.teams}
        agents={assignment.agents}
        canAssign={canAssign}
        canEditContact={can(actor.role, "leads.edit")}
        initial={{
          id: lead.id,
          firstName: lead.firstName,
          lastName: lead.lastName,
          fullName: lead.fullName,
          phone: lead.phone,
          alternatePhone: lead.alternatePhone,
          email: lead.email,
          companyName: lead.companyName,
          businessName: lead.businessName,
          city: lead.city,
          state: lead.state,
          pincode: lead.pincode,
          address: lead.address,
          sourceId: lead.sourceId,
          sourceName: lead.source.name,
          status: lead.status,
          priority: lead.priority,
          assignedToId: lead.assignedToId,
          assignedTeamId: lead.assignedTeamId,
          description: lead.description,
          nextFollowUpAt: lead.nextFollowUpAt,
          tagIds: lead.tags.map((tag) => tag.tagId),
        }}
      />
    </div>
  );
}
