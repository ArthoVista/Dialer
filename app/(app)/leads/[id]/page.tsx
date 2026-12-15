import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, Pencil } from "lucide-react";

import { LeadActions } from "@/components/leads/lead-actions";
import { LeadPriorityBadge, LeadStatusBadge } from "@/components/leads/lead-badges";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  LEAD_ACTIVITY_LABELS,
  LEAD_STATUS_LABELS,
} from "@/lib/leads/constants";
import {
  getLeadAssignmentOptions,
  getLeadDetail,
  listActiveLeadTags,
} from "@/lib/services/leads";

export const metadata: Metadata = { title: "Lead details" };

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[165px_minmax(0,1fr)] sm:items-baseline sm:gap-4">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-[13px] text-foreground">{children ?? "—"}</dd>
    </div>
  );
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();
  const { id } = await params;
  const query = await searchParams;

  let lead;

  try {
    lead = await getLeadDetail(actor, id);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  if (
    !can(actor.role, "leads.viewAll") &&
    !can(actor.role, "leads.viewTeam") &&
    !can(actor.role, "leads.viewAssigned")
  ) {
    redirect("/dashboard");
  }

  const canAssign = can(actor.role, "leads.assign") && !lead.deletedAt;
  const canEdit = (can(actor.role, "leads.edit") || can(actor.role, "leads.editAssigned")) && !lead.deletedAt;
  const canArchive = can(actor.role, "leads.archive") && !lead.deletedAt;
  const canTag = can(actor.role, "leads.tag") && !lead.deletedAt;

  const [registeredTags, assignment] = await Promise.all([
    listActiveLeadTags(),
    canAssign
      ? getLeadAssignmentOptions(actor)
      : Promise.resolve({ teams: [], agents: [] }),
  ]);

  const tagMap = new Map(registeredTags.map((tag) => [tag.id, tag]));
  for (const assignmentTag of lead.tags) {
    if (!tagMap.has(assignmentTag.tagId)) {
      tagMap.set(assignmentTag.tagId, {
        id: assignmentTag.tagId,
        name: assignmentTag.tag.name,
      });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/leads"><ArrowLeft aria-hidden="true" />All leads</Link>
        </Button>
        <PageHeader
          title={lead.fullName}
          description={`${lead.leadNumber} · ${lead.phone}${lead.email ? ` · ${lead.email}` : ""}`}
          actions={
            <>
              <LeadStatusBadge status={lead.status} />
              <LeadPriorityBadge priority={lead.priority} />
              {canEdit ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/leads/${lead.id}/edit`}><Pencil aria-hidden="true" />Edit lead</Link>
                </Button>
              ) : null}
            </>
          }
        />
      </div>

      {query.created === "1" || query.updated === "1" ? (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-success/20 bg-success/10 px-4 py-2.5 text-[13px] text-success">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {query.created === "1" ? "Lead created." : "Lead updated."}
        </div>
      ) : null}

      {lead.deletedAt ? (
        <div className="rounded-lg border border-border bg-muted px-4 py-2.5 text-[13px] text-muted-foreground">
          This lead was archived on {formatDateTime(lead.deletedAt)}. It is read-only.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Panel title="Lead details">
            <dl className="divide-y divide-border/70 px-5">
              <DetailRow label="Lead number">{lead.leadNumber}</DetailRow>
              <DetailRow label="Phone">{lead.phone}</DetailRow>
              <DetailRow label="Alternate phone">{lead.alternatePhone}</DetailRow>
              <DetailRow label="Email">{lead.email}</DetailRow>
              <DetailRow label="Company">{lead.companyName}</DetailRow>
              <DetailRow label="Business name">{lead.businessName}</DetailRow>
              <DetailRow label="Location">{[lead.city, lead.state, lead.pincode].filter(Boolean).join(", ")}</DetailRow>
              <DetailRow label="Address">{lead.address}</DetailRow>
              <DetailRow label="Source">{lead.source.name}</DetailRow>
              <DetailRow label="Assigned agent">{lead.assignedTo?.name ?? "Unassigned"}</DetailRow>
              <DetailRow label="Assigned team">{lead.assignedTeam?.name ?? "No team"}</DetailRow>
              <DetailRow label="Created">{formatDateTime(lead.createdAt)} by {lead.createdBy.name}</DetailRow>
              <DetailRow label="Last contacted">{lead.lastContactedAt ? formatDateTime(lead.lastContactedAt) : "Not recorded"}</DetailRow>
              <DetailRow label="Next follow-up">{lead.nextFollowUpAt ? formatDateTime(lead.nextFollowUpAt) : "Not scheduled"}</DetailRow>
              <DetailRow label="Last updated">{formatDateTime(lead.updatedAt)}</DetailRow>
              <DetailRow label="Description">
                <span className="whitespace-pre-wrap">{lead.description || "—"}</span>
              </DetailRow>
            </dl>
          </Panel>

          <Panel title="Activity timeline" description="Lead changes, notes, assignments and imports.">
            {lead.activities.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-muted-foreground">No activity recorded.</p>
            ) : (
              <ol className="divide-y divide-border/70 px-5">
                {lead.activities.map((activity) => (
                  <li key={activity.id} className="flex gap-3 py-3.5">
                    <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] text-foreground">
                        <span className="font-medium">{LEAD_ACTIVITY_LABELS[activity.type] ?? activity.type}</span>
                        {" — "}
                        {activity.summary}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {activity.actor?.name ?? "System"} · {formatDateTime(activity.createdAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel title="Notes" description={`${lead.notes.length} note${lead.notes.length === 1 ? "" : "s"}`}>
            {lead.notes.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-muted-foreground">No notes yet. Add one from the actions panel.</p>
            ) : (
              <ul className="divide-y divide-border/70 px-5">
                {lead.notes.map((note) => (
                  <li key={note.id} className="py-3.5">
                    <p className="whitespace-pre-wrap text-[13px] leading-6 text-foreground">{note.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{note.author.name} · {formatDateTime(note.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="grid gap-6 sm:grid-cols-2">
            <Panel title="Assignment history">
              {lead.assignments.length === 0 ? (
                <p className="px-5 py-5 text-[13px] text-muted-foreground">No assignment history.</p>
              ) : (
                <ul className="divide-y divide-border/70 px-5">
                  {lead.assignments.map((assignment) => (
                    <li key={assignment.id} className="py-3">
                      <p className="text-[13px] text-foreground">{assignment.toUser?.name ?? assignment.toTeam?.name ?? "Unassigned"}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {assignment.assignedBy?.name ?? "System"} · {formatDateTime(assignment.createdAt)}
                        {assignment.reason ? ` · ${assignment.reason}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Status history">
              {lead.statusHistory.length === 0 ? (
                <p className="px-5 py-5 text-[13px] text-muted-foreground">No status changes recorded.</p>
              ) : (
                <ul className="divide-y divide-border/70 px-5">
                  {lead.statusHistory.map((entry) => (
                    <li key={entry.id} className="py-3">
                      <p className="text-[13px] text-foreground">
                        {entry.fromStatus ? `${LEAD_STATUS_LABELS[entry.fromStatus]} → ` : ""}
                        {LEAD_STATUS_LABELS[entry.toStatus]}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {entry.changedBy?.name ?? "System"} · {formatDateTime(entry.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>

        <div className="space-y-6">
          <Panel title="Actions" description="Permission checks run again on the server.">
            <LeadActions
              leadId={lead.id}
              status={lead.status}
              priority={lead.priority}
              nextFollowUpAt={lead.nextFollowUpAt}
              canEdit={canEdit}
              canAssign={canAssign}
              canArchive={canArchive}
              canTag={canTag}
              tags={[...tagMap.values()]}
              selectedTagIds={lead.tags.map((tag) => tag.tagId)}
              teams={assignment.teams}
              agents={assignment.agents}
              currentTeamId={lead.assignedTeamId}
              currentAgentId={lead.assignedToId}
            />
          </Panel>

          <Panel title="Overview">
            <dl className="divide-y divide-border/70 px-5">
              <DetailRow label="Status"><LeadStatusBadge status={lead.status} /></DetailRow>
              <DetailRow label="Priority"><LeadPriorityBadge priority={lead.priority} /></DetailRow>
              <DetailRow label="Source">{lead.source.name}</DetailRow>
              <DetailRow label="Created">{formatDate(lead.createdAt)}</DetailRow>
              <DetailRow label="Tags">{lead.tags.length > 0 ? lead.tags.map((tag) => tag.tag.name).join(", ") : "None"}</DetailRow>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}
