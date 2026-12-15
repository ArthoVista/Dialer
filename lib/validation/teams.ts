import { z } from "zod";

const descriptionSchema = z
  .string()
  .trim()
  .max(500, "Use 500 characters or fewer.");

export const createTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter at least 2 characters.")
    .max(80, "Use 80 characters or fewer."),
  description: descriptionSchema.optional(),
  managerId: z
    .string()
    .trim()
    .refine((value) => value === "" || z.string().uuid().safeParse(value).success, {
      message: "Choose a valid manager.",
    })
    .optional(),
});

export const updateTeamSchema = createTeamSchema.extend({
  isActive: z.coerce.boolean().optional(),
});

export const addTeamMemberSchema = z.object({
  userId: z.string().uuid("Choose a valid agent."),
});
