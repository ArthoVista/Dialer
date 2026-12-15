"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { AlertTriangle, Loader2, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createLeadAction, checkLeadDuplicatesAction, updateLeadAction } from "@/lib/actions/leads";
import { initialActionState } from "@/lib/actions/types";
import {
  LEAD_PRIORITIES,
  LEAD_PRIORITY_LABELS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
} from "@/lib/leads/constants";
import type { LeadPriority, LeadStatus } from "@/lib/generated/prisma/enums";
import type { DuplicateCandidate } from "@/lib/services/leads/duplicates";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none transition-colors hover:border-input focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1.5 text-xs text-destructive" role="alert">
      {message}
    </p>
  );
}

function SubmitButton({ mode, blocked }: { mode: "create" | "edit"; blocked: boolean }) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" variant="accent" disabled={pending || blocked}>
      {pending ? (
        <>
          <Loader2 aria-hidden="true" className="animate-spin" />
          Saving…
        </>
      ) : (
        <>
          <Save aria-hidden="true" />
          {mode === "create" ? "Create lead" : "Save changes"}
        </>
      )}
    </Button>
  );
}

interface LeadFormProps {
  mode: "create" | "edit";
  sources: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
  teams: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string; email: string; teamId: string }>;
  canAssign: boolean;
  canEditContact: boolean;
  initial?: {
    id: string;
    firstName: string;
    lastName: string | null;
    fullName: string;
    phone: string;
    alternatePhone: string | null;
    email: string | null;
    companyName: string | null;
    businessName: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    address: string | null;
    sourceId: string;
    sourceName: string;
    status: LeadStatus;
    priority: LeadPriority;
    assignedToId: string | null;
    assignedTeamId: string | null;
    description: string | null;
    nextFollowUpAt: Date | null;
    tagIds: string[];
  };
}

export function LeadForm({
  mode,
  sources,
  tags,
  teams,
  agents,
  canAssign,
  canEditContact,
  initial,
}: LeadFormProps) {
  const [state, formAction] = useActionState(
    mode === "create" ? createLeadAction : updateLeadAction,
    initialActionState,
  );
  const [duplicates, setDuplicates] = React.useState<
    Array<Omit<DuplicateCandidate, "createdAt"> & { createdAt: string }>
  >([]);
  const [checking, setChecking] = React.useState(false);
  const [teamId, setTeamId] = React.useState(initial?.assignedTeamId ?? "");
  const [agentId, setAgentId] = React.useState(initial?.assignedToId ?? "");
  const [allowDuplicate, setAllowDuplicate] = React.useState(false);

  const visibleAgents = teamId
    ? agents.filter((agent) => agent.teamId === teamId)
    : agents;

  async function runDuplicateCheck(form: HTMLFormElement) {
    const data = new FormData(form);
    const phone = String(data.get("phone") ?? "");
    const email = String(data.get("email") ?? "");

    if (!phone.trim()) return [];

    setChecking(true);
    try {
      const matches = await checkLeadDuplicatesAction(
        phone,
        email,
        initial?.id,
      );
      setDuplicates(matches);
      return matches;
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (!canEditContact || checking) return;

    const matches = await runDuplicateCheck(event.currentTarget);

    if (matches.length > 0 && !allowDuplicate) {
      event.preventDefault();
    }
  }

  const dateValue = initial?.nextFollowUpAt
    ? new Date(initial.nextFollowUpAt).toISOString().slice(0, 16)
    : "";

  return (
    <form
      action={formAction}
      onSubmit={handleSubmit}
      className="space-y-6"
      noValidate
    >
      {initial ? <input type="hidden" name="leadId" value={initial.id} /> : null}

      {state.status === "error" && state.message ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
        >
          {state.message}
        </div>
      ) : null}

      {duplicates.length > 0 ? (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4">
          <div className="flex items-start gap-2">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-foreground">
                Possible duplicate
              </p>
              <p className="text-xs leading-5 text-muted-foreground">
                This phone or email matches {duplicates.length} existing lead
                {duplicates.length === 1 ? "" : "s"}. Open the existing record, or
                confirm that this is a separate enquiry.
              </p>
              <ul className="mt-2 space-y-1">
                {duplicates.map((duplicate) => (
                  <li key={duplicate.id} className="text-xs">
                    <Link
                      href={`/leads/${duplicate.id}`}
                      target="_blank"
                      className="font-medium text-accent hover:underline"
                    >
                      {duplicate.leadNumber} · {duplicate.fullName}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      {duplicate.phone} · {duplicate.reason.replaceAll("_", " ").toLowerCase()}
                    </span>
                  </li>
                ))}
              </ul>
              <label className="mt-3 flex items-start gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  name="allowDuplicate"
                  checked={allowDuplicate}
                  onChange={(event) => setAllowDuplicate(event.target.checked)}
                  className="mt-0.5 size-3.5 accent-[var(--accent)]"
                />
                Create a separate lead for a different enquiry from this contact.
              </label>
            </div>
          </div>
        </div>
      ) : (
        <input type="hidden" name="allowDuplicate" value={allowDuplicate ? "on" : ""} />
      )}

      <section className="rounded-xl border border-border bg-surface shadow-panel">
        <header className="border-b border-border/80 px-5 py-3">
          <h2 className="text-sm font-semibold">Contact</h2>
        </header>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label htmlFor="lead-first-name" className="mb-1.5 block text-[13px] font-medium">
              First name
            </label>
            <Input
              id="lead-first-name"
              name="firstName"
              defaultValue={initial?.firstName ?? ""}
              disabled={!canEditContact}
              aria-invalid={Boolean(state.fieldErrors?.firstName)}
            />
            <FieldError message={state.fieldErrors?.firstName} />
          </div>
          <div>
            <label htmlFor="lead-last-name" className="mb-1.5 block text-[13px] font-medium">
              Last name
            </label>
            <Input
              id="lead-last-name"
              name="lastName"
              defaultValue={initial?.lastName ?? ""}
              disabled={!canEditContact}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="lead-full-name" className="mb-1.5 block text-[13px] font-medium">
              Full name
            </label>
            <Input
              id="lead-full-name"
              name="fullName"
              defaultValue={initial?.fullName ?? ""}
              disabled={!canEditContact}
              placeholder="Used when a first and last name are not separated"
            />
            <FieldError message={state.fieldErrors?.fullName} />
          </div>
          <div>
            <label htmlFor="lead-phone" className="mb-1.5 block text-[13px] font-medium">
              Phone <span className="text-destructive">*</span>
            </label>
            <Input
              id="lead-phone"
              name="phone"
              type="tel"
              defaultValue={initial?.phone ?? ""}
              onBlur={(event) => {
                const form = event.currentTarget.form;
                if (form) void runDuplicateCheck(form);
              }}
              disabled={!canEditContact}
              required
              placeholder="+91 98765 43210"
              aria-invalid={Boolean(state.fieldErrors?.phone)}
            />
            <FieldError message={state.fieldErrors?.phone} />
          </div>
          <div>
            <label htmlFor="lead-alternate-phone" className="mb-1.5 block text-[13px] font-medium">
              Alternate phone
            </label>
            <Input
              id="lead-alternate-phone"
              name="alternatePhone"
              type="tel"
              defaultValue={initial?.alternatePhone ?? ""}
              disabled={!canEditContact}
            />
          </div>
          <div>
            <label htmlFor="lead-email" className="mb-1.5 block text-[13px] font-medium">
              Email
            </label>
            <Input
              id="lead-email"
              name="email"
              type="email"
              defaultValue={initial?.email ?? ""}
              onBlur={(event) => {
                const form = event.currentTarget.form;
                if (form) void runDuplicateCheck(form);
              }}
              disabled={!canEditContact}
              aria-invalid={Boolean(state.fieldErrors?.email)}
            />
            <FieldError message={state.fieldErrors?.email} />
          </div>
          <div>
            <label htmlFor="lead-source" className="mb-1.5 block text-[13px] font-medium">
              Lead source <span className="text-destructive">*</span>
            </label>
            <select
              id="lead-source"
              name="sourceId"
              defaultValue={initial?.sourceId ?? ""}
              className={selectClassName}
              required
              disabled={!canEditContact}
            >
              <option value="" disabled>
                Choose a source
              </option>
              {initial &&
              !sources.some((source) => source.id === initial.sourceId) ? (
                <option value={initial.sourceId}>{initial.sourceName} (inactive)</option>
              ) : null}
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name}
                </option>
              ))}
            </select>
            <FieldError message={state.fieldErrors?.sourceId} />
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface shadow-panel">
        <header className="border-b border-border/80 px-5 py-3">
          <h2 className="text-sm font-semibold">Business and location</h2>
        </header>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label htmlFor="lead-company" className="mb-1.5 block text-[13px] font-medium">Company</label>
            <Input id="lead-company" name="companyName" defaultValue={initial?.companyName ?? ""} disabled={!canEditContact} />
          </div>
          <div>
            <label htmlFor="lead-business" className="mb-1.5 block text-[13px] font-medium">Business name</label>
            <Input id="lead-business" name="businessName" defaultValue={initial?.businessName ?? ""} disabled={!canEditContact} />
          </div>
          <div>
            <label htmlFor="lead-city" className="mb-1.5 block text-[13px] font-medium">City</label>
            <Input id="lead-city" name="city" defaultValue={initial?.city ?? ""} disabled={!canEditContact} />
          </div>
          <div>
            <label htmlFor="lead-state" className="mb-1.5 block text-[13px] font-medium">State</label>
            <Input id="lead-state" name="state" defaultValue={initial?.state ?? ""} disabled={!canEditContact} />
          </div>
          <div>
            <label htmlFor="lead-pincode" className="mb-1.5 block text-[13px] font-medium">Pincode</label>
            <Input id="lead-pincode" name="pincode" defaultValue={initial?.pincode ?? ""} disabled={!canEditContact} />
          </div>
          <div>
            <label htmlFor="lead-address" className="mb-1.5 block text-[13px] font-medium">Address</label>
            <Input id="lead-address" name="address" defaultValue={initial?.address ?? ""} disabled={!canEditContact} />
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface shadow-panel">
        <header className="border-b border-border/80 px-5 py-3">
          <h2 className="text-sm font-semibold">Pipeline and ownership</h2>
        </header>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label htmlFor="lead-status" className="mb-1.5 block text-[13px] font-medium">Status</label>
            <select
              id="lead-status"
              name="status"
              defaultValue={initial?.status ?? "NEW"}
              className={selectClassName}
              disabled={mode === "edit"}
            >
              {LEAD_STATUSES.map((status) => (
                <option key={status} value={status}>{LEAD_STATUS_LABELS[status]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lead-priority" className="mb-1.5 block text-[13px] font-medium">Priority</label>
            <select id="lead-priority" name="priority" defaultValue={initial?.priority ?? "MEDIUM"} className={selectClassName}>
              {LEAD_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>{LEAD_PRIORITY_LABELS[priority]}</option>
              ))}
            </select>
          </div>

          {canAssign ? (
            <>
              <div>
                <label htmlFor="lead-team" className="mb-1.5 block text-[13px] font-medium">Team</label>
                <select
                  id="lead-team"
                  name="assignedTeamId"
                  value={teamId}
                  onChange={(event) => {
                    setTeamId(event.target.value);
                    setAgentId("");
                  }}
                  className={selectClassName}
                >
                  <option value="">Unassigned</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>{team.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="lead-agent" className="mb-1.5 block text-[13px] font-medium">Agent</label>
                <select
                  id="lead-agent"
                  name="assignedToId"
                  value={agentId}
                  onChange={(event) => {
                    setAgentId(event.target.value);
                    const agent = agents.find((item) => item.id === event.target.value);
                    if (agent) setTeamId(agent.teamId);
                  }}
                  className={selectClassName}
                >
                  <option value="">Team queue</option>
                  {visibleAgents.map((agent) => (
                    <option key={agent.id} value={agent.id}>{agent.name}</option>
                  ))}
                </select>
              </div>
            </>
          ) : null}

          <div>
            <label htmlFor="lead-follow-up" className="mb-1.5 block text-[13px] font-medium">Next follow-up</label>
            <Input id="lead-follow-up" name="nextFollowUpAt" type="datetime-local" defaultValue={dateValue} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="lead-description" className="mb-1.5 block text-[13px] font-medium">Description</label>
            <textarea
              id="lead-description"
              name="description"
              defaultValue={initial?.description ?? ""}
              rows={4}
              className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground shadow-panel outline-none transition-colors placeholder:text-muted-foreground/80 hover:border-input focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25"
              placeholder="Requirement, enquiry context or next step"
            />
          </div>
        </div>
      </section>

      {tags.length > 0 ? (
        <section className="rounded-xl border border-border bg-surface shadow-panel">
          <header className="border-b border-border/80 px-5 py-3">
            <h2 className="text-sm font-semibold">Tags</h2>
          </header>
          <div className="flex flex-wrap gap-x-5 gap-y-2.5 p-5">
            {tags.map((tag) => (
              <label key={tag.id} className="flex items-center gap-2 text-[13px] text-foreground">
                <input
                  type="checkbox"
                  name="tagIds"
                  value={tag.id}
                  defaultChecked={initial?.tagIds.includes(tag.id)}
                  className="size-3.5 accent-[var(--accent)]"
                />
                {tag.name}
              </label>
            ))}
          </div>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {checking ? (
          <span className="text-xs text-muted-foreground">Checking for duplicates…</span>
        ) : null}
        <Button asChild variant="outline">
          <Link href={initial ? `/leads/${initial.id}` : "/leads"}>Cancel</Link>
        </Button>
        <SubmitButton mode={mode} blocked={duplicates.length > 0 && !allowDuplicate} />
      </div>
    </form>
  );
}
