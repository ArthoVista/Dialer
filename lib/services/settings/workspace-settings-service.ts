import type { CampaignStatus } from "@/lib/generated/prisma/enums";
import { requirePermission } from "@/lib/auth/authorization";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import {
  DEFAULT_RULES,
  defaultSchedule,
  type RulesInput,
  type ScheduleDayInput,
} from "@/lib/services/campaigns/campaigns";
import { getTelephonyStatus } from "@/lib/services/telephony";
import type { TelephonyStatusView } from "@/lib/services/telephony";
import { getExotelConfigStatus } from "@/lib/telephony/exotel/config";
import { getEffectiveEnv } from "@/lib/settings/effective-env";

const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export interface CampaignScheduleView {
  id: string;
  name: string;
  campaignCode: string;
  status: CampaignStatus;
  timezone: string;
  days: ScheduleDayInput[];
}

export interface CallingGatesView {
  manualCallingEnabled: boolean;
  progressiveCallingEnabled: boolean;
  accountCallVerified: boolean;
}

export interface ServerCallingWindowView {
  startHour: number | null;
  endHour: number | null;
  isActive: boolean;
  timezone: "Asia/Kolkata";
}

export interface WorkspaceSettingsView {
  telephony: TelephonyStatusView;
  gates: CallingGatesView;
  defaults: RulesInput;
  defaultsSchedule: ScheduleDayInput[];
  serverWindow: ServerCallingWindowView;
  campaigns: CampaignScheduleView[];
  totalCampaigns: number;
}

type DayWindow = Pick<ScheduleDayInput, "dayOfWeek" | "startTime" | "endTime" | "isEnabled">;

/**
 * Short human summary of a weekly schedule, e.g.
 * "Mon–Fri 09:00–18:00 · Sat–Sun off". Consecutive days with the same
 * window are merged. Pure helper; reads only stored values.
 */
export function summarizeSchedule(days: DayWindow[]): string {
  if (days.length === 0) return "No schedule saved";

  const sorted = [...days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const groups: Array<{
    first: number;
    last: number;
    isEnabled: boolean;
    startTime: string;
    endTime: string;
  }> = [];

  for (const day of sorted) {
    const previous = groups[groups.length - 1];
    const sameWindow =
      previous &&
      previous.isEnabled === day.isEnabled &&
      previous.endTime === day.endTime &&
      previous.startTime === day.startTime &&
      previous.last === day.dayOfWeek - 1;

    if (sameWindow) {
      previous.last = day.dayOfWeek;
      continue;
    }

    groups.push({
      first: day.dayOfWeek,
      last: day.dayOfWeek,
      isEnabled: day.isEnabled,
      startTime: day.startTime,
      endTime: day.endTime,
    });
  }

  return groups
    .map((group) => {
      const range =
        group.first === group.last
          ? DAY_SHORT[group.first]
          : `${DAY_SHORT[group.first]}–${DAY_SHORT[group.last]}`;
      return group.isEnabled
        ? `${range} ${group.startTime}–${group.endTime}`
        : `${range} off`;
    })
    .join(" · ");
}

export async function getWorkspaceSettings(
  actor: Actor,
): Promise<WorkspaceSettingsView> {
  requirePermission(actor, "settings.manage");

  const config = getExotelConfigStatus(await getEffectiveEnv());

  const [telephony, campaigns, totalCampaigns] = await Promise.all([
    getTelephonyStatus(actor),
    db.campaign.findMany({
      where: { status: { not: "ARCHIVED" } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 50,
      select: {
        id: true,
        name: true,
        campaignCode: true,
        status: true,
        timezone: true,
        schedules: {
          orderBy: { dayOfWeek: "asc" },
          select: {
            dayOfWeek: true,
            startTime: true,
            endTime: true,
            isEnabled: true,
            timezone: true,
          },
        },
      },
    }),
    db.campaign.count({ where: { status: { not: "ARCHIVED" } } }),
  ]);

  const startHour = config.callingWindowStartHour;
  const endHour = config.callingWindowEndHour;

  return {
    telephony,
    gates: {
      manualCallingEnabled: config.manualCallingEnabled,
      progressiveCallingEnabled: config.progressiveCallingEnabled,
      accountCallVerified: config.accountCallVerified,
    },
    defaults: DEFAULT_RULES,
    defaultsSchedule: defaultSchedule(),
    serverWindow: {
      startHour,
      endHour,
      isActive: startHour !== null && endHour !== null,
      timezone: "Asia/Kolkata",
    },
    campaigns: campaigns.map((campaign) => ({
      id: campaign.id,
      name: campaign.name,
      campaignCode: campaign.campaignCode,
      status: campaign.status,
      timezone: campaign.timezone,
      days: campaign.schedules,
    })),
    totalCampaigns,
  };
}
