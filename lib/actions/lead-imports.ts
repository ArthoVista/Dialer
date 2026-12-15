"use server";

import { revalidatePath } from "next/cache";

import { isAppError } from "@/lib/errors";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import {
  configureLeadImport,
  processLeadImport,
} from "@/lib/services/leads/imports";
import type {
  ImportOptions,
  ImportReport,
  ImportValidationSummary,
} from "@/lib/leads/import/types";

export async function configureImportAction(
  importId: string,
  mapping: Record<string, number | null>,
  options: ImportOptions,
): Promise<{
  ok: boolean;
  message?: string;
  summary?: ImportValidationSummary;
}> {
  const actor = await requireUser();

  try {
    const summary = await configureLeadImport(actor, importId, mapping, options);
    revalidatePath("/leads/import");
    return { ok: true, summary };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.message
        : "The file could not be validated.",
    };
  }
}

export async function processImportAction(
  importId: string,
): Promise<{ ok: boolean; message?: string; report?: ImportReport }> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    const report = await processLeadImport(actor, importId, meta.ipAddress);
    revalidatePath("/leads/import");
    revalidatePath("/leads");
    revalidatePath("/dashboard");
    return { ok: true, report };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.message
        : "The import could not be completed.",
    };
  }
}
