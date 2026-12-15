import { z } from "zod";

import {
  CAMPAIGN_LEAD_STATUSES,
  CAMPAIGN_PRIORITIES,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  LEAD_PRIORITY_MODES,
} from "@/lib/campaigns/constants";
import { LEAD_PRIORITIES } from "@/lib/leads/constants";

export function isValidTimezone(value: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const timeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm format.");

export const timezoneSchema = z
  .string()
  .trim()
  .min(3, "Choose a timezone.")
  .max(64)
  .refine(isValidTimezone, "Choose a valid timezone.");

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer for ${label}.`)
    .optional()
    .transform((value) => (value ? value : undefined));

const optionalDate = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined))
  .refine(
    (value) => value === undefined || !Number.isNaN(Date.parse(value)),
    "Choose a valid date.",
  );

export const campaignCodeSchema = z
  .string()
  .trim()
  .min(3, "Campaign code needs at least 3 characters.")
  .max(40, "Use 40 characters or fewer.")
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    "Use letters, numbers, hyphens or underscores.",
  )
  .transform((value) => value.toUpperCase());

export const campaignBasicSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Enter at least 2 characters.")
      .max(160, "Use 160 characters or fewer."),
    campaignCode: campaignCodeSchema,
    description: optionalText(2000, "description"),
    objective: optionalText(1000, "objective"),
    campaignType: z.enum(CAMPAIGN_TYPES as [string, ...string[]]),
    priority: z.enum(CAMPAIGN_PRIORITIES as [string, ...string[]]),
    startDate: optionalDate,
    endDate: optionalDate,
    timezone: timezoneSchema.default("Asia/Kolkata"),
  })
  .superRefine((data, context) => {
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      if (end < start) {
        context.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "End date must be on or after the start date.",
        });
      }
    }
  });

export const campaignUpdateSchema = campaignBasicSchema;

export const campaignRulesSchema = z.object({
  maxAttempts: z.coerce
    .number()
    .int("Use a whole number.")
    .min(1, "Maximum attempts must be at least 1.")
    .max(20, "Maximum attempts must be 20 or fewer."),
  retryIntervalMinutes: z.coerce
    .number()
    .int("Use a whole number.")
    .min(1, "Retry interval must be at least 1 minute.")
    .max(10080, "Retry interval must be 10080 minutes (7 days) or fewer."),
  leadPriorityMode: z.enum(LEAD_PRIORITY_MODES as [string, ...string[]]),
  allowCallbacks: z.coerce.boolean(),
  allowFollowUps: z.coerce.boolean(),
  respectDoNotCall: z.coerce.boolean(),
  timezone: timezoneSchema,
});

export const campaignScheduleDaySchema = z
  .object({
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: timeSchema,
    endTime: timeSchema,
    isEnabled: z.coerce.boolean(),
    timezone: timezoneSchema,
  })
  .superRefine((data, context) => {
    if (data.isEnabled && data.endTime <= data.startTime) {
      context.addIssue({
        code: "custom",
        path: ["endTime"],
        message: "End time must be later than start time.",
      });
    }
  });

export const campaignScheduleSchema = z.object({
  days: z.array(campaignScheduleDaySchema).length(7),
});

export const campaignLeadStatusSchema = z.object({
  status: z.enum(CAMPAIGN_LEAD_STATUSES as [string, ...string[]]),
});

export const campaignLeadPrioritySchema = z.object({
  priority: z.enum(LEAD_PRIORITIES as [string, ...string[]]),
});

export const callingScriptSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Enter a script title.")
    .max(160, "Use 160 characters or fewer."),
  greeting: z.string().trim().max(2000).optional().transform((v) => v ?? ""),
  qualification: z.string().trim().max(4000).optional().transform((v) => v ?? ""),
  productInfo: z.string().trim().max(4000).optional().transform((v) => v ?? ""),
  objections: z.string().trim().max(4000).optional().transform((v) => v ?? ""),
  closing: z.string().trim().max(2000).optional().transform((v) => v ?? ""),
  notes: z.string().trim().max(2000).optional().transform((v) => v ?? ""),
  content: optionalText(20000, "script content"),
  makeActive: z.coerce.boolean().optional(),
});

export function buildScriptContent(input: {
  greeting?: string;
  qualification?: string;
  productInfo?: string;
  objections?: string;
  closing?: string;
  notes?: string;
  content?: string;
}): string {
  if (input.content && input.content.trim().length > 0) {
    return input.content.trim();
  }

  const sections: Array<[string, string | undefined]> = [
    ["Opening greeting", input.greeting],
    ["Qualification questions", input.qualification],
    ["Product / service information", input.productInfo],
    ["Objection handling", input.objections],
    ["Closing statement", input.closing],
    ["Notes for the agent", input.notes],
  ];

  return sections
    .filter(([, value]) => value && value.trim().length > 0)
    .map(([heading, value]) => `${heading}\n${value!.trim()}`)
    .join("\n\n");
}

export const campaignListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(CAMPAIGN_STATUSES as [string, ...string[]]).optional(),
  type: z.enum(CAMPAIGN_TYPES as [string, ...string[]]).optional(),
  priority: z.enum(CAMPAIGN_PRIORITIES as [string, ...string[]]).optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  sort: z
    .enum(["createdAt", "updatedAt", "name", "status", "startDate", "endDate"])
    .optional(),
  direction: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(5).max(50).catch(10),
});

export const leadCandidateQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(40).optional(),
  sourceId: z.string().uuid().optional(),
  priority: z.string().trim().max(40).optional(),
  city: z.string().trim().max(80).optional(),
  tagId: z.string().uuid().optional(),
  selectAllMatching: z.coerce.boolean().optional().default(false),
});
