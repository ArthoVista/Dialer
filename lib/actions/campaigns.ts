"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { isAppError } from "@/lib/errors";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import type {
  CampaignLeadStatus,
  CampaignPriority,
  CampaignStatus,
  CampaignType,
  LeadPriority,
  LeadPriorityMode,
} from "@/lib/generated/prisma/enums";
import {
  addCampaignLeads,
  assignCampaignAgents,
  assignCampaignTeams,
  createCampaign,
  createScriptVersion,
  removeCampaignAgent,
  removeCampaignLead,
  removeCampaignTeam,
  resolveMatchingLeadIds,
  setActiveScriptVersion,
  setCampaignLeadPriority,
  setCampaignLeadStatus,
  transitionCampaign,
  updateCampaign,
  updateRulesAndSchedule,
  type ScheduleDayInput,
} from "@/lib/services/campaigns";
import {
  buildScriptContent,
  callingScriptSchema,
  campaignBasicSchema,
  campaignLeadPrioritySchema,
  campaignLeadStatusSchema,
  campaignRulesSchema,
  campaignScheduleDaySchema,
} from "@/lib/validation/campaigns";

function safeMessage(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

function refreshCampaignViews(campaignId?: string) {
  revalidatePath("/campaigns");
  revalidatePath("/dashboard");
  if (campaignId) {
    revalidatePath(`/campaigns/${campaignId}`);
  }
}

function parseSchedule(prefixDays: Array<Record<string, FormDataEntryValue | null>>): ScheduleDayInput[] | null {
  const days: ScheduleDayInput[] = [];

  for (const raw of prefixDays) {
    const parsed = campaignScheduleDaySchema.safeParse(raw);
    if (!parsed.success) return null;
    days.push({
      dayOfWeek: Number(parsed.data.dayOfWeek),
      startTime: String(parsed.data.startTime),
      endTime: String(parsed.data.endTime),
      isEnabled: Boolean(parsed.data.isEnabled),
      timezone: String(parsed.data.timezone),
    });
  }

  return days;
}

export async function createCampaignAction(input: {
  basic: unknown;
  leadIds: string[];
  teamIds: string[];
  agentIds: string[];
  rules: unknown;
  schedule: unknown[];
  target: "DRAFT" | "SCHEDULED" | "ACTIVE";
  leadFilter?: {
    q?: string;
    status?: string;
    sourceId?: string;
    priority?: string;
    city?: string;
    tagId?: string;
    selectAllMatching?: boolean;
  };
}): Promise<{ ok: boolean; message?: string; campaignId?: string }> {
  const actor = await requireUser();

  const basic = campaignBasicSchema.safeParse(input.basic);
  const rules = campaignRulesSchema.safeParse(input.rules);

  if (!basic.success) {
    return { ok: false, message: basic.error.issues[0]?.message ?? "Check the campaign details." };
  }
  if (!rules.success) {
    return { ok: false, message: rules.error.issues[0]?.message ?? "Check the campaign rules." };
  }

  const scheduleParsed = parseSchedule(
    (input.schedule ?? []).map((day) => day as Record<string, FormDataEntryValue | null>),
  );
  if (!scheduleParsed || scheduleParsed.length !== 7) {
    return { ok: false, message: "Check the weekly schedule. Each day needs a start and end time." };
  }

  try {
    let leadIds = input.leadIds ?? [];

    if (input.leadFilter?.selectAllMatching) {
      const matching = await resolveMatchingLeadIds(actor, {
        ...input.leadFilter,
        excludeDnd: rules.data.respectDoNotCall,
      });
      leadIds = [...new Set([...leadIds, ...matching])];
    }

    const meta = await getRequestMeta();
    const created = await createCampaign(
      actor,
      {
        name: basic.data.name,
        campaignCode: basic.data.campaignCode,
        description: basic.data.description,
        objective: basic.data.objective,
        campaignType: basic.data.campaignType as CampaignType,
        priority: basic.data.priority as CampaignPriority,
        startDate: basic.data.startDate,
        endDate: basic.data.endDate,
        timezone: basic.data.timezone,
        leadIds,
        teamIds: input.teamIds ?? [],
        agentIds: input.agentIds ?? [],
        rules: {
          maxAttempts: rules.data.maxAttempts,
          retryIntervalMinutes: rules.data.retryIntervalMinutes,
          leadPriorityMode: rules.data.leadPriorityMode as LeadPriorityMode,
          allowCallbacks: Boolean(rules.data.allowCallbacks),
          allowFollowUps: Boolean(rules.data.allowFollowUps),
          respectDoNotCall: Boolean(rules.data.respectDoNotCall),
          timezone: rules.data.timezone,
        },
        schedule: scheduleParsed,
        status: input.target === "SCHEDULED" ? "SCHEDULED" : "DRAFT",
      },
      meta.ipAddress,
    );

    if (input.target === "ACTIVE") {
      await transitionCampaign(actor, created.id, "ACTIVE", meta.ipAddress);
    }

    refreshCampaignViews(created.id);
    return { ok: true, campaignId: created.id, message: "Campaign created." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The campaign could not be created.") };
  }
}

export async function updateCampaignAction(
  campaignId: string,
  basic: unknown,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = campaignBasicSchema.safeParse(basic);

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the campaign details." };
  }

  try {
    const meta = await getRequestMeta();
    await updateCampaign(
      actor,
      campaignId,
      {
        name: parsed.data.name,
        campaignCode: parsed.data.campaignCode,
        description: parsed.data.description,
        objective: parsed.data.objective,
        campaignType: parsed.data.campaignType as CampaignType,
        priority: parsed.data.priority as CampaignPriority,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        timezone: parsed.data.timezone,
      },
      meta.ipAddress,
    );
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The campaign could not be updated.") };
  }

  refreshCampaignViews(campaignId);
  return { ok: true, message: "Campaign updated." };
}

export async function transitionCampaignAction(
  campaignId: string,
  target: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const valid: CampaignStatus[] = ["SCHEDULED", "ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"];

  if (!valid.includes(target as CampaignStatus)) {
    return { ok: false, message: "Choose a valid campaign action." };
  }

  try {
    const meta = await getRequestMeta();
    await transitionCampaign(actor, campaignId, target as CampaignStatus, meta.ipAddress);
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The campaign status could not be changed.") };
  }

  refreshCampaignViews(campaignId);
  return { ok: true, message: "Campaign status updated. No calls were started." };
}

export async function addCampaignLeadsAction(
  campaignId: string,
  leadIds: string[],
): Promise<ActionResult & { added?: number; skippedDuplicates?: number }> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    const result = await addCampaignLeads(actor, campaignId, leadIds, meta.ipAddress);
    refreshCampaignViews(campaignId);
    return {
      ok: true,
      added: result.added,
      skippedDuplicates: result.skippedDuplicates,
      message: `${result.added} lead${result.added === 1 ? "" : "s"} added to the campaign.`,
    };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The leads could not be added.") };
  }
}

export async function addMatchingLeadsAction(
  campaignId: string,
  filter: { q?: string; status?: string; sourceId?: string; priority?: string; city?: string; tagId?: string },
): Promise<ActionResult & { added?: number }> {
  const actor = await requireUser();

  try {
    const ids = await resolveMatchingLeadIds(actor, { ...filter, excludeDnd: true });
    const meta = await getRequestMeta();
    const result = await addCampaignLeads(actor, campaignId, ids, meta.ipAddress);
    refreshCampaignViews(campaignId);
    return { ok: true, added: result.added, message: `${result.added} matching lead${result.added === 1 ? "" : "s"} added.` };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Matching leads could not be added.") };
  }
}

export async function removeCampaignLeadAction(campaignLeadId: string): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    const result = await removeCampaignLead(actor, campaignLeadId, meta.ipAddress);
    refreshCampaignViews(result.campaignId);
    return { ok: true, message: "Lead removed from campaign. The CRM lead is unchanged." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The lead could not be removed.") };
  }
}

export async function setCampaignLeadStatusAction(
  campaignLeadId: string,
  status: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = campaignLeadStatusSchema.safeParse({ status });

  if (!parsed.success) return { ok: false, message: "Choose a valid campaign lead status." };

  try {
    const meta = await getRequestMeta();
    const result = await setCampaignLeadStatus(
      actor,
      campaignLeadId,
      parsed.data.status as CampaignLeadStatus,
      meta.ipAddress,
    );
    refreshCampaignViews(result.campaignId);
    return { ok: true, message: "Campaign lead status updated. CRM status unchanged." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The status could not be updated.") };
  }
}

export async function setCampaignLeadPriorityAction(
  campaignLeadId: string,
  priority: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = campaignLeadPrioritySchema.safeParse({ priority });

  if (!parsed.success) return { ok: false, message: "Choose a valid priority." };

  try {
    const meta = await getRequestMeta();
    const result = await setCampaignLeadPriority(
      actor,
      campaignLeadId,
      parsed.data.priority as LeadPriority,
      meta.ipAddress,
    );
    refreshCampaignViews(result.campaignId);
    return { ok: true, message: "Priority updated." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The priority could not be updated.") };
  }
}

export async function assignAgentsAction(
  campaignId: string,
  agentIds: string[],
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    const result = await assignCampaignAgents(actor, campaignId, agentIds, meta.ipAddress);
    refreshCampaignViews(campaignId);
    return { ok: true, message: `${result.assigned} agent${result.assigned === 1 ? "" : "s"} assigned.` };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The agents could not be assigned.") };
  }
}

export async function removeAgentAction(campaignId: string, agentId: string): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    await removeCampaignAgent(actor, campaignId, agentId, meta.ipAddress);
    refreshCampaignViews(campaignId);
    return { ok: true, message: "Agent removed. Assignment history is preserved." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The agent could not be removed.") };
  }
}

export async function assignTeamsAction(
  campaignId: string,
  teamIds: string[],
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    const result = await assignCampaignTeams(actor, campaignId, teamIds, meta.ipAddress);
    refreshCampaignViews(campaignId);
    return { ok: true, message: `${result.assigned} team${result.assigned === 1 ? "" : "s"} assigned.` };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The teams could not be assigned.") };
  }
}

export async function removeTeamAction(campaignId: string, teamId: string): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    await removeCampaignTeam(actor, campaignId, teamId, meta.ipAddress);
    refreshCampaignViews(campaignId);
    return { ok: true, message: "Team removed. Assignment history is preserved." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The team could not be removed.") };
  }
}

export async function updateRulesAction(
  campaignId: string,
  rulesInput: unknown,
  scheduleInput: unknown,
): Promise<ActionResult> {
  const actor = await requireUser();
  const rules = campaignRulesSchema.safeParse(rulesInput);

  if (!rules.success) {
    return { ok: false, message: rules.error.issues[0]?.message ?? "Check the campaign rules." };
  }

  const schedule = parseSchedule(
    (Array.isArray(scheduleInput) ? scheduleInput : []).map(
      (day) => day as Record<string, FormDataEntryValue | null>,
    ),
  );
  if (!schedule || schedule.length !== 7) {
    return { ok: false, message: "Check the weekly schedule. End time must be later than start time." };
  }

  try {
    const meta = await getRequestMeta();
    await updateRulesAndSchedule(
      actor,
      campaignId,
      {
        maxAttempts: rules.data.maxAttempts,
        retryIntervalMinutes: rules.data.retryIntervalMinutes,
        leadPriorityMode: rules.data.leadPriorityMode as LeadPriorityMode,
        allowCallbacks: Boolean(rules.data.allowCallbacks),
        allowFollowUps: Boolean(rules.data.allowFollowUps),
        respectDoNotCall: Boolean(rules.data.respectDoNotCall),
        timezone: rules.data.timezone,
      },
      schedule,
      meta.ipAddress,
    );
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Rules and schedule could not be saved.") };
  }

  refreshCampaignViews(campaignId);
  return { ok: true, message: "Rules and schedule saved. No dialing behavior was started." };
}

export async function createScriptAction(
  campaignId: string,
  input: unknown,
): Promise<ActionResult & { version?: number }> {
  const actor = await requireUser();
  const parsed = callingScriptSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the script." };
  }

  const content = buildScriptContent(parsed.data);

  try {
    const meta = await getRequestMeta();
    const created = await createScriptVersion(
      actor,
      campaignId,
      { title: parsed.data.title, content, makeActive: Boolean(parsed.data.makeActive) },
      meta.ipAddress,
    );
    refreshCampaignViews(campaignId);
    return { ok: true, version: created.version, message: `Script version ${created.version} saved.` };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The script could not be saved.") };
  }
}

export async function activateScriptAction(
  campaignId: string,
  scriptId: string,
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    await setActiveScriptVersion(actor, campaignId, scriptId, meta.ipAddress);
    refreshCampaignViews(campaignId);
    return { ok: true, message: "Active script version updated." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The script version could not be activated.") };
  }
}
