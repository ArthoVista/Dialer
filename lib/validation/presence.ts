import { z } from "zod";

import { AGENT_STATUSES } from "@/lib/presence/transitions";

export const presenceStatusSchema = z.enum(AGENT_STATUSES);
