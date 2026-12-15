import { z } from "zod";

import { LEAD_PRIORITIES, LEAD_STATUSES } from "@/lib/leads/constants";

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer for ${label}.`)
    .optional()
    .transform((value) => (value ? value : undefined));

const optionalEmail = z
  .string()
  .trim()
  .max(254, "Use 254 characters or fewer.")
  .optional()
  .transform((value) => (value ? value : undefined))
  .refine(
    (value) => value === undefined || z.string().email().safeParse(value).success,
    { message: "Enter a valid email address." },
  );

const optionalUuid = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined))
  .refine(
    (value) => value === undefined || z.string().uuid().safeParse(value).success,
    { message: "Choose a valid option." },
  );

const namePart = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter the ${label}.`)
    .max(80, `Use 80 characters or fewer.`);

export const createLeadSchema = z
  .object({
    firstName: optionalText(80, "first name"),
    lastName: optionalText(80, "last name"),
    fullName: optionalText(160, "full name"),
    phone: z.string().trim().min(1, "Enter a phone number."),
    alternatePhone: optionalText(32, "alternate phone"),
    email: optionalEmail,
    companyName: optionalText(160, "company name"),
    businessName: optionalText(160, "business name"),
    city: optionalText(80, "city"),
    state: optionalText(80, "state"),
    pincode: optionalText(12, "pincode"),
    address: optionalText(500, "address"),
    sourceId: z.string().uuid("Choose a lead source."),
    status: z.enum(LEAD_STATUSES as [string, ...string[]]).optional(),
    priority: z.enum(LEAD_PRIORITIES as [string, ...string[]]).optional(),
    assignedToId: optionalUuid,
    assignedTeamId: optionalUuid,
    description: optionalText(2000, "description"),
    nextFollowUpAt: optionalText(40, "follow-up date"),
    tagIds: z.array(z.string().uuid()).max(20).optional(),
    allowDuplicate: z.coerce.boolean().optional(),
  })
  .superRefine((data, context) => {
    if (!data.fullName && !data.firstName) {
      context.addIssue({
        code: "custom",
        path: ["firstName"],
        message: "Enter a first name or a full name.",
      });
    }
  });

export const updateLeadSchema = z.object({
  firstName: namePart("first name").optional(),
  lastName: optionalText(80, "last name"),
  fullName: optionalText(160, "full name"),
  phone: z.string().trim().min(1, "Enter a phone number.").optional(),
  alternatePhone: optionalText(32, "alternate phone"),
  email: optionalEmail,
  companyName: optionalText(160, "company name"),
  businessName: optionalText(160, "business name"),
  city: optionalText(80, "city"),
  state: optionalText(80, "state"),
  pincode: optionalText(12, "pincode"),
  address: optionalText(500, "address"),
  priority: z.enum(LEAD_PRIORITIES as [string, ...string[]]).optional(),
  description: optionalText(2000, "description"),
  nextFollowUpAt: optionalText(40, "follow-up date"),
  allowDuplicate: z.coerce.boolean().optional(),
});

export const leadStatusSchema = z.object({
  status: z.enum(LEAD_STATUSES as [string, ...string[]]),
  reason: optionalText(300, "reason"),
});

export const leadPrioritySchema = z.object({
  priority: z.enum(LEAD_PRIORITIES as [string, ...string[]]),
});

export const assignLeadSchema = z.object({
  assignedToId: optionalUuid,
  assignedTeamId: optionalUuid,
  reason: optionalText(300, "reason"),
});

export const leadNoteSchema = z.object({
  body: z
    .string()
    .trim()
    .min(2, "Enter a note.")
    .max(2000, "Use 2000 characters or fewer."),
});

export const leadTagSchema = z.object({
  tagId: z.string().uuid("Choose a tag."),
});

export const followUpSchema = z.object({
  nextFollowUpAt: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || !Number.isNaN(Date.parse(value)),
      "Choose a valid date.",
    ),
});

export const leadListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(LEAD_STATUSES as [string, ...string[]]).optional(),
  priority: z.enum(LEAD_PRIORITIES as [string, ...string[]]).optional(),
  sourceId: z.string().uuid().optional(),
  assignedToId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  sort: z
    .enum(["createdAt", "updatedAt", "fullName", "status", "priority", "nextFollowUpAt"])
    .optional(),
  direction: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(10).max(50).catch(20),
});

export const sourceInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter at least 2 characters.")
    .max(80, "Use 80 characters or fewer."),
  code: z
    .string()
    .trim()
    .min(2, "Enter a code.")
    .max(40, "Use 40 characters or fewer.")
    .regex(/^[A-Za-z0-9_]+$/, "Use letters, numbers or underscores only."),
  description: optionalText(300, "description"),
  isActive: z.coerce.boolean().optional(),
});

export const tagInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter at least 2 characters.")
    .max(60, "Use 60 characters or fewer."),
  isActive: z.coerce.boolean().optional(),
});
