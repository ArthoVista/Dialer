import { createHash } from "node:crypto";

import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  DuplicateStrategy,
  LeadPriority,
  LeadStatus,
} from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import {
  LEAD_PRIORITIES,
  LEAD_STATUSES,
} from "@/lib/leads/constants";
import { normalizeEmail, normalizePhone } from "@/lib/leads/phone";
import { isUuid } from "@/lib/services/leads/access";
import {
  autoMapHeaders,
  normaliseMapping,
  type ImportField,
} from "@/lib/leads/import/mapping";
import {
  MAX_IMPORT_BYTES,
  parseImportFile,
} from "@/lib/leads/import/parse";
import type {
  ImportErrorRow,
  ImportListRow,
  ImportOptions,
  ImportReport,
  ImportRowData,
  ImportUploadResult,
  ImportValidationSummary,
} from "@/lib/leads/import/types";

function valueAt(values: string[], index: number | null): string {
  if (index === null) return "";
  return (values[index] ?? "").trim();
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function assertImportOptions(
  options: ImportOptions,
): Promise<{ sourceName: string; teamId: string | null; agentId: string | null }> {
  if (!LEAD_STATUSES.includes(options.defaultStatus)) {
    throw new AppError("INVALID", "Choose a valid default status.");
  }

  if (!LEAD_PRIORITIES.includes(options.defaultPriority)) {
    throw new AppError("INVALID", "Choose a valid default priority.");
  }

  if (options.duplicateStrategy !== "SKIP" && options.duplicateStrategy !== "ALLOW") {
    throw new AppError("INVALID", "Choose a duplicate strategy.");
  }

  if (!isUuid(options.sourceId)) {
    throw new AppError("INVALID", "Choose an active lead source.");
  }

  const source = await db.leadSource.findUnique({
    where: { id: options.sourceId },
    select: { id: true, name: true, isActive: true },
  });

  if (!source || !source.isActive) {
    throw new AppError("INVALID", "Choose an active lead source.");
  }

  let teamId = options.targetTeamId || null;
  const agentId = options.targetAgentId || null;

  if (agentId) {
    if (!isUuid(agentId)) {
      throw new AppError("INVALID", "Choose an active agent in an active team.");
    }

    const agent = await db.user.findUnique({
      where: { id: agentId },
      select: {
        id: true,
        role: true,
        isActive: true,
        teamMembership: {
          select: { teamId: true, team: { select: { isActive: true } } },
        },
      },
    });

    if (
      !agent ||
      agent.role !== "AGENT" ||
      !agent.isActive ||
      !agent.teamMembership?.team.isActive
    ) {
      throw new AppError("INVALID", "Choose an active agent in an active team.");
    }

    if (teamId && teamId !== agent.teamMembership.teamId) {
      throw new AppError("INVALID", "The selected agent is not in that team.");
    }

    teamId = agent.teamMembership.teamId;
  }

  if (teamId) {
    if (!isUuid(teamId)) {
      throw new AppError("INVALID", "Choose an active team.");
    }

    const team = await db.team.findUnique({
      where: { id: teamId },
      select: { id: true, isActive: true },
    });

    if (!team || !team.isActive) {
      throw new AppError("INVALID", "Choose an active team.");
    }
  }

  return { sourceName: source.name, teamId, agentId };
}

export async function createLeadImport(
  actor: Actor,
  input: {
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  },
): Promise<ImportUploadResult> {
  requirePermission(actor, "leads.import");

  if (input.buffer.byteLength === 0) {
    throw new AppError("INVALID", "The file is empty.");
  }

  if (input.buffer.byteLength > MAX_IMPORT_BYTES) {
    throw new AppError("INVALID", "Use a file of 5 MB or smaller.");
  }

  const fileHash = createHash("sha256").update(input.buffer).digest("hex");
  const existing = await db.leadImport.findFirst({
    where: {
      fileHash,
      status: "COMPLETED",
      createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
    select: { id: true, createdAt: true },
  });

  if (existing) {
    throw new AppError(
      "CONFLICT",
      "This exact file was already imported in the last seven days. Open that import report instead.",
    );
  }

  const sheet = await parseImportFile(input.fileName, input.buffer);

  const created = await db.$transaction(async (tx) => {
    const record = await tx.leadImport.create({
      data: {
        fileName: input.fileName,
        mimeType: input.mimeType || "application/octet-stream",
        fileSize: input.buffer.byteLength,
        fileHash,
        uploadedById: actor.id,
        headers: sheet.headers,
        totalRows: sheet.rows.length,
      },
      select: { id: true },
    });

    await tx.leadImportRow.createMany({
      data: sheet.rows.map((row) => ({
        importId: record.id,
        rowNumber: row.rowNumber,
        rawData: row.values,
      })),
    });

    return record;
  });

  return {
    importId: created.id,
    headers: sheet.headers,
    preview: sheet.rows.slice(0, 8),
    totalRows: sheet.rows.length,
    autoMapping: autoMapHeaders(sheet.headers),
  };
}

interface ValidatedRow {
  rowNumber: number;
  rawData: string[];
  data?: ImportRowData;
  error?: string;
}

export async function configureLeadImport(
  actor: Actor,
  importId: string,
  rawMapping: unknown,
  options: ImportOptions,
): Promise<ImportValidationSummary> {
  requirePermission(actor, "leads.import");

  if (!isUuid(importId)) throw new AppError("NOT_FOUND", "Import not found.");

  const record = await db.leadImport.findUnique({
    where: { id: importId },
    include: {
      rows: { orderBy: { rowNumber: "asc" } },
    },
  });

  if (!record) throw new AppError("NOT_FOUND", "Import not found.");

  if (record.status === "PROCESSING" || record.status === "COMPLETED") {
    throw new AppError("CONFLICT", "This import can no longer be configured.");
  }

  const mapping = normaliseMapping(rawMapping);

  if (mapping.phone === null || (mapping.fullName === null && mapping.firstName === null)) {
    throw new AppError(
      "INVALID",
      "Map both a name column and a phone column before validating.",
    );
  }

  const resolved = await assertImportOptions(options);
  const validated: ValidatedRow[] = [];

  for (const row of record.rows) {
    const values = Array.isArray(row.rawData)
      ? row.rawData.map((value) => String(value ?? ""))
      : [];

    const mappedValue = (field: ImportField) => valueAt(values, mapping[field]);
    const fullName = mappedValue("fullName");
    const firstName = mappedValue("firstName");
    const lastName = mappedValue("lastName");
    const combinedName = fullName || [firstName, lastName].filter(Boolean).join(" ");
    const phoneRaw = mappedValue("phone");

    if (!combinedName.trim()) {
      validated.push({ rowNumber: row.rowNumber, rawData: values, error: "Name is required." });
      continue;
    }

    if (!phoneRaw) {
      validated.push({ rowNumber: row.rowNumber, rawData: values, error: "Phone is required." });
      continue;
    }

    const phone = normalizePhone(phoneRaw);

    if (!phone.ok) {
      validated.push({ rowNumber: row.rowNumber, rawData: values, error: phone.message });
      continue;
    }

    const alternateRaw = mappedValue("alternatePhone");
    const alternate = alternateRaw ? normalizePhone(alternateRaw) : null;

    if (alternate && !alternate.ok) {
      validated.push({ rowNumber: row.rowNumber, rawData: values, error: alternate.message });
      continue;
    }

    const emailRaw = mappedValue("email");
    const email = normalizeEmail(emailRaw);

    if (email && !isEmail(email)) {
      validated.push({ rowNumber: row.rowNumber, rawData: values, error: "Email is invalid." });
      continue;
    }

    const statusRaw = mappedValue("status").toUpperCase().replace(/\s+/g, "_");
    const priorityRaw = mappedValue("priority").toUpperCase().replace(/\s+/g, "_");
    const status = (statusRaw || options.defaultStatus) as LeadStatus;
    const priority = (priorityRaw || options.defaultPriority) as LeadPriority;

    if (!LEAD_STATUSES.includes(status)) {
      validated.push({ rowNumber: row.rowNumber, rawData: values, error: `Unsupported status: ${statusRaw}` });
      continue;
    }

    if (!LEAD_PRIORITIES.includes(priority)) {
      validated.push({ rowNumber: row.rowNumber, rawData: values, error: `Unsupported priority: ${priorityRaw}` });
      continue;
    }

    const names = combinedName.split(/\s+/);

    validated.push({
      rowNumber: row.rowNumber,
      rawData: values,
      data: {
        fullName: combinedName,
        firstName: firstName || names[0],
        lastName: lastName || (names.length > 1 ? names.slice(1).join(" ") : undefined),
        phone: phone.display,
        normalizedPhone: phone.normalized,
        alternatePhone: alternate?.ok ? alternate.display : undefined,
        alternatePhoneNormalized: alternate?.ok ? alternate.normalized : undefined,
        email: email ?? undefined,
        companyName: mappedValue("companyName") || undefined,
        businessName: mappedValue("businessName") || undefined,
        city: mappedValue("city") || undefined,
        state: mappedValue("state") || undefined,
        pincode: mappedValue("pincode") || undefined,
        address: mappedValue("address") || undefined,
        priority,
        status,
        description: mappedValue("description") || undefined,
      },
    });
  }

  // In-file duplicates: first occurrence wins; the phone is the primary key.
  const seenPhones = new Map<string, number>();
  const seenEmails = new Map<string, number>();

  for (const row of validated) {
    if (!row.data) continue;

    const phoneRow = seenPhones.get(row.data.normalizedPhone);
    const emailRow = row.data.email ? seenEmails.get(row.data.email) : undefined;
    const duplicateRow = phoneRow ?? emailRow;

    if (duplicateRow !== undefined) {
      row.data.duplicateReason =
        phoneRow !== undefined && emailRow !== undefined
          ? "PHONE_AND_EMAIL"
          : phoneRow !== undefined
            ? "PHONE"
            : "EMAIL";
      row.error = `Duplicate within this file (first at row ${duplicateRow}).`;
    } else {
      seenPhones.set(row.data.normalizedPhone, row.rowNumber);
      if (row.data.email) seenEmails.set(row.data.email, row.rowNumber);
    }
  }

  // Database duplicates, fetched in bounded chunks instead of one query per row.
  const phones = [...new Set(validated.flatMap((row) => row.data ? [row.data.normalizedPhone] : []))];
  const emails = [...new Set(validated.flatMap((row) => row.data?.email ? [row.data.email] : []))];
  const phoneMatches = new Map<string, { id: string; leadNumber: string; normalizedPhone: string; email: string | null }>();
  const emailMatches = new Map<string, { id: string; leadNumber: string; normalizedPhone: string; email: string | null }>();

  const chunk = <T,>(items: T[], size = 250): T[][] => {
    const output: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
      output.push(items.slice(index, index + size));
    }
    return output;
  };

  for (const phonesChunk of chunk(phones)) {
    const leads = await db.lead.findMany({
      where: { deletedAt: null, normalizedPhone: { in: phonesChunk } },
      select: { id: true, leadNumber: true, normalizedPhone: true, email: true },
      orderBy: { createdAt: "asc" },
    });

    for (const lead of leads) {
      if (!phoneMatches.has(lead.normalizedPhone)) phoneMatches.set(lead.normalizedPhone, lead);
    }
  }

  for (const emailsChunk of chunk(emails)) {
    const leads = await db.lead.findMany({
      where: { deletedAt: null, email: { in: emailsChunk } },
      select: { id: true, leadNumber: true, normalizedPhone: true, email: true },
      orderBy: { createdAt: "asc" },
    });

    for (const lead of leads) {
      if (lead.email && !emailMatches.has(lead.email)) emailMatches.set(lead.email, lead);
    }
  }

  for (const row of validated) {
    if (!row.data) continue;
    const phoneMatch = phoneMatches.get(row.data.normalizedPhone);
    const emailMatch = row.data.email ? emailMatches.get(row.data.email) : undefined;
    const match = phoneMatch ?? emailMatch;

    if (!match) continue;

    row.data.duplicateOfLeadId = match.id;
    row.data.duplicateReason =
      phoneMatch && emailMatch
        ? "PHONE_AND_EMAIL"
        : phoneMatch
          ? "PHONE"
          : "EMAIL";

    if (!row.error) {
      row.error = `Matches existing lead ${match.leadNumber}.`;
    }
  }

  const invalidRows = validated.filter((row) => !row.data).length;
  const duplicateDetected = validated.filter(
    (row) => row.data?.duplicateOfLeadId || row.data?.duplicateReason,
  ).length;
  const pendingRows = validated.filter(
    (row) =>
      row.data &&
      !(options.duplicateStrategy === "SKIP" && (row.data.duplicateOfLeadId || row.data.duplicateReason)),
  ).length;

  await db.$transaction(async (tx) => {
    for (const row of validated) {
      const isDuplicate =
        Boolean(row.data) &&
        options.duplicateStrategy === "SKIP" &&
        Boolean(row.data?.duplicateOfLeadId || row.data?.duplicateReason);

      await tx.leadImportRow.update({
        where: { importId_rowNumber: { importId, rowNumber: row.rowNumber } },
        data: {
          normalizedData: row.data ? (row.data as unknown as Prisma.InputJsonValue) : undefined,
          status: !row.data ? "FAILED" : isDuplicate ? "DUPLICATE" : "PENDING",
          reason: row.error ?? null,
          duplicateOfLeadId: row.data?.duplicateOfLeadId ?? null,
          leadId: null,
        },
      });
    }

    await tx.leadImport.update({
      where: { id: importId },
      data: {
        mapping: mapping as unknown as Prisma.InputJsonValue,
        sourceId: options.sourceId,
        targetTeamId: resolved.teamId,
        targetAgentId: resolved.agentId,
        defaultStatus: options.defaultStatus,
        defaultPriority: options.defaultPriority,
        duplicateStrategy: options.duplicateStrategy,
        status: "MAPPED",
        totalRows: validated.length,
        importedRows: 0,
        skippedRows: 0,
        failedRows: invalidRows,
        duplicateRows: duplicateDetected,
        completedAt: null,
      },
    });
  });

  return {
    totalRows: validated.length,
    validRows: pendingRows,
    invalidRows,
    duplicateRows: duplicateDetected,
    errors: validated
      .filter((row) => row.error)
      .slice(0, 50)
      .map((row) => ({ rowNumber: row.rowNumber, reason: row.error! })),
  };
}

function parseRowData(value: Prisma.JsonValue | null): ImportRowData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as unknown as ImportRowData;
  return data.normalizedPhone && data.fullName ? data : null;
}

function safeRowError(error: unknown): string {
  return error instanceof AppError
    ? error.message
    : "This row could not be imported.";
}

export async function processLeadImport(
  actor: Actor,
  importId: string,
  ipAddress?: string | null,
): Promise<ImportReport> {
  requirePermission(actor, "leads.import");

  if (!isUuid(importId)) throw new AppError("NOT_FOUND", "Import not found.");

  const record = await db.leadImport.findUnique({
    where: { id: importId },
    include: {
      source: { select: { id: true, name: true, isActive: true } },
      targetTeam: { select: { id: true, name: true, isActive: true } },
      targetAgent: { select: { id: true, name: true, isActive: true } },
    },
  });

  if (!record) throw new AppError("NOT_FOUND", "Import not found.");

  if (record.status === "COMPLETED") {
    return getLeadImportReport(actor, importId);
  }

  if (record.status === "UPLOADED") {
    throw new AppError("CONFLICT", "Map the columns and validate the file first.");
  }

  if (record.status === "PROCESSING") {
    throw new AppError("CONFLICT", "This import is already processing. Refresh the report shortly.");
  }

  const claimed = await db.leadImport.updateMany({
    where: { id: importId, status: { in: ["MAPPED", "FAILED"] } },
    data: { status: "PROCESSING" },
  });

  if (claimed.count === 0) {
    const current = await db.leadImport.findUnique({
      where: { id: importId },
      select: { status: true },
    });

    if (current?.status === "COMPLETED") {
      return getLeadImportReport(actor, importId);
    }

    throw new AppError("CONFLICT", "This import cannot be processed right now.");
  }

  try {
    if (!record.source || !record.source.isActive) {
      throw new AppError("INVALID", "Choose an active source before importing.");
    }

    if (record.targetTeam && !record.targetTeam.isActive) {
      throw new AppError("INVALID", "The target team is inactive.");
    }

    if (record.targetAgent && !record.targetAgent.isActive) {
      throw new AppError("INVALID", "The target agent is inactive.");
    }

    const pendingRows = await db.leadImportRow.findMany({
      where: { importId, status: "PENDING" },
      orderBy: { rowNumber: "asc" },
    });

    const batchSize = 25;

    for (let index = 0; index < pendingRows.length; index += batchSize) {
      const batch = pendingRows.slice(index, index + batchSize);

      for (const row of batch) {
        const data = parseRowData(row.normalizedData);

        if (!data) {
          await db.leadImportRow.update({
            where: { id: row.id },
            data: { status: "FAILED", reason: "Validated row data is missing." },
          });
          continue;
        }

        try {
          await db.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-phone:${data.normalizedPhone}`}))`;

            const existing = await tx.lead.findFirst({
              where: {
                deletedAt: null,
                OR: [
                  { normalizedPhone: data.normalizedPhone },
                  ...(data.email ? [{ email: data.email }] : []),
                ],
              },
              select: { id: true, leadNumber: true, normalizedPhone: true, email: true },
            });

            if (existing && record.duplicateStrategy === "SKIP") {
              await tx.leadImportRow.update({
                where: { id: row.id },
                data: {
                  status: "DUPLICATE",
                  reason: `Existing lead ${existing.leadNumber}`,
                  duplicateOfLeadId: existing.id,
                },
              });
              await tx.leadDuplicateMatch.create({
                data: {
                  matchedLeadId: existing.id,
                  reason: existing.normalizedPhone === data.normalizedPhone ? "PHONE" : "EMAIL",
                  decision: "IMPORT_SKIPPED",
                  actorId: actor.id,
                  importId,
                },
              });
              return;
            }

            const sequence = await tx.leadSequence.upsert({
              where: { id: 1 },
              update: { value: { increment: 1 } },
              create: { id: 1, value: 1 },
              select: { value: true },
            });

            const lead = await tx.lead.create({
              data: {
                leadNumber: `LD-${String(sequence.value).padStart(6, "0")}`,
                firstName: data.firstName,
                lastName: data.lastName ?? null,
                fullName: data.fullName,
                phone: data.phone,
                normalizedPhone: data.normalizedPhone,
                alternatePhone: data.alternatePhone ?? null,
                alternatePhoneNormalized: data.alternatePhoneNormalized ?? null,
                email: data.email ?? null,
                companyName: data.companyName ?? null,
                businessName: data.businessName ?? null,
                city: data.city ?? null,
                state: data.state ?? null,
                pincode: data.pincode ?? null,
                address: data.address ?? null,
                sourceId: record.sourceId!,
                status: data.status,
                priority: data.priority,
                assignedToId: record.targetAgentId,
                assignedTeamId: record.targetTeamId,
                createdById: actor.id,
                description: data.description ?? null,
                customFields: {
                  importId,
                  importRow: row.rowNumber,
                },
              },
              select: { id: true, leadNumber: true },
            });

            if (record.targetAgentId || record.targetTeamId) {
              await tx.leadAssignment.create({
                data: {
                  leadId: lead.id,
                  toUserId: record.targetAgentId,
                  toTeamId: record.targetTeamId,
                  assignedById: actor.id,
                  reason: "Imported lead assignment",
                },
              });
            }

            await tx.leadActivity.create({
              data: {
                leadId: lead.id,
                actorId: actor.id,
                type: "IMPORTED",
                summary: `Imported from ${record.fileName} (row ${row.rowNumber})`,
              },
            });

            const duplicateMatch = existing;
            if (duplicateMatch) {
              await tx.leadDuplicateMatch.create({
                data: {
                  leadId: lead.id,
                  matchedLeadId: duplicateMatch.id,
                  reason: duplicateMatch.normalizedPhone === data.normalizedPhone ? "PHONE" : "EMAIL",
                  decision: "IMPORT_OVERRIDDEN",
                  actorId: actor.id,
                  importId,
                },
              });
            } else if (data.duplicateOfLeadId) {
              await tx.leadDuplicateMatch.create({
                data: {
                  leadId: lead.id,
                  matchedLeadId: data.duplicateOfLeadId,
                  reason: data.duplicateReason ?? "PHONE",
                  decision: "IMPORT_OVERRIDDEN",
                  actorId: actor.id,
                  importId,
                },
              });
            }

            await tx.leadImportRow.update({
              where: { id: row.id },
              data: { status: "IMPORTED", leadId: lead.id, reason: null },
            });
          });
        } catch (error) {
          await db.leadImportRow.update({
            where: { id: row.id },
            data: { status: "FAILED", reason: safeRowError(error) },
          });
        }
      }

      const counts = await db.leadImportRow.groupBy({
        by: ["status"],
        where: { importId },
        _count: { _all: true },
      });
      const countFor = (status: string) =>
        counts.find((count) => count.status === status)?._count._all ?? 0;

      await db.leadImport.update({
        where: { id: importId },
        data: {
          importedRows: countFor("IMPORTED"),
          duplicateRows: countFor("DUPLICATE"),
          failedRows: countFor("FAILED"),
          skippedRows: countFor("SKIPPED"),
        },
      });
    }

    // Duplicates skipped during mapping may not have a lead id for in-file matches.
    await db.leadDuplicateMatch.deleteMany({
      where: { importId, decision: "IMPORT_SKIPPED" },
    });

    const duplicateRows = await db.leadImportRow.findMany({
      where: { importId, status: "DUPLICATE" },
      select: { duplicateOfLeadId: true, normalizedData: true },
    });

    const skippedMatches: Array<{
      matchedLeadId: string;
      reason: "PHONE" | "EMAIL" | "PHONE_AND_EMAIL";
    }> = [];

    for (const duplicateRow of duplicateRows) {
      if (!duplicateRow.duplicateOfLeadId) continue;
      const data = parseRowData(duplicateRow.normalizedData);
      skippedMatches.push({
        matchedLeadId: duplicateRow.duplicateOfLeadId,
        reason: data?.duplicateReason ?? "PHONE",
      });
    }

    if (skippedMatches.length > 0) {
      await db.leadDuplicateMatch.createMany({
        data: skippedMatches.map((match) => ({
          matchedLeadId: match.matchedLeadId,
          reason: match.reason,
          decision: "IMPORT_SKIPPED" as const,
          actorId: actor.id,
          importId,
        })),
      });
    }

    const finalCounts = await db.leadImportRow.groupBy({
      by: ["status"],
      where: { importId },
      _count: { _all: true },
    });
    const finalCount = (status: string) =>
      finalCounts.find((count) => count.status === status)?._count._all ?? 0;

    await db.leadImport.update({
      where: { id: importId },
      data: {
        status: "COMPLETED",
        importedRows: finalCount("IMPORTED"),
        duplicateRows: finalCount("DUPLICATE"),
        failedRows: finalCount("FAILED"),
        skippedRows: finalCount("SKIPPED"),
        completedAt: new Date(),
      },
    });
  } catch (error) {
    await db.leadImport.update({
      where: { id: importId },
      data: { status: "FAILED" },
    });

    throw error instanceof AppError
      ? error
      : new AppError("CONFLICT", "The import stopped before completing. Retry to continue remaining rows.");
  }

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_IMPORTED",
    entityType: "lead_import",
    entityId: importId,
    metadata: { fileName: record.fileName },
    ipAddress,
  });

  return getLeadImportReport(actor, importId);
}

function reportFromRecord(
  record: Awaited<ReturnType<typeof loadImportRecord>>,
  errors: ImportErrorRow[],
): ImportReport {
  if (!record) throw new AppError("NOT_FOUND", "Import not found.");

  return {
    id: record.id,
    fileName: record.fileName,
    fileSize: record.fileSize,
    status: record.status,
    duplicateStrategy: record.duplicateStrategy,
    uploadedBy: record.uploader.name,
    createdAt: record.createdAt,
    completedAt: record.completedAt,
    sourceName: record.source?.name ?? null,
    targetTeamName: record.targetTeam?.name ?? null,
    targetAgentName: record.targetAgent?.name ?? null,
    totalRows: record.totalRows,
    importedRows: record.importedRows,
    skippedRows: record.skippedRows,
    failedRows: record.failedRows,
    duplicateRows: record.duplicateRows,
    errors,
  };
}

async function loadImportRecord(importId: string) {
  if (!isUuid(importId)) return null;

  return db.leadImport.findUnique({
    where: { id: importId },
    include: {
      uploader: { select: { name: true } },
      source: { select: { name: true } },
      targetTeam: { select: { name: true } },
      targetAgent: { select: { name: true } },
    },
  });
}

function errorRows(
  rows: Array<{
    rowNumber: number;
    status: string;
    reason: string | null;
    normalizedData: Prisma.JsonValue | null;
  }>,
): ImportErrorRow[] {
  return rows.map((row) => {
    const data = parseRowData(row.normalizedData);
    return {
      rowNumber: row.rowNumber,
      status: row.status as ImportErrorRow["status"],
      reason: row.reason,
      name: data?.fullName ?? null,
      phone: data?.phone ?? null,
      email: data?.email ?? null,
    };
  });
}

export async function getLeadImportReport(
  actor: Actor,
  importId: string,
): Promise<ImportReport> {
  requirePermission(actor, "leads.import");
  const record = await loadImportRecord(importId);
  const rows = await db.leadImportRow.findMany({
    where: { importId, status: { in: ["FAILED", "DUPLICATE"] } },
    orderBy: { rowNumber: "asc" },
    take: 1000,
    select: {
      rowNumber: true,
      status: true,
      reason: true,
      normalizedData: true,
    },
  });

  return reportFromRecord(record, errorRows(rows));
}

export async function listLeadImports(actor: Actor): Promise<ImportListRow[]> {
  requirePermission(actor, "leads.import");
  const rows = await db.leadImport.findMany({
    orderBy: { createdAt: "desc" },
    take: 25,
    include: { uploader: { select: { name: true } } },
  });

  return rows.map((row) => ({
    id: row.id,
    fileName: row.fileName,
    status: row.status,
    totalRows: row.totalRows,
    importedRows: row.importedRows,
    skippedRows: row.skippedRows,
    failedRows: row.failedRows,
    duplicateRows: row.duplicateRows,
    uploadedBy: row.uploader.name,
    createdAt: row.createdAt,
  }));
}

export async function getImportErrorCsv(
  actor: Actor,
  importId: string,
): Promise<{ fileName: string; csv: string }> {
  const report = await getLeadImportReport(actor, importId);
  const escape = (value: string | null) => `"${(value ?? "").replaceAll('"', '""')}"`;
  const lines = [
    ["Row", "Status", "Reason", "Name", "Phone", "Email"].map(escape).join(","),
    ...report.errors.map((row) =>
      [
        String(row.rowNumber),
        row.status,
        row.reason,
        row.name,
        row.phone,
        row.email,
      ]
        .map((value) => escape(value))
        .join(","),
    ),
  ];

  return {
    fileName: `${report.fileName.replace(/\.[^.]+$/, "")}-errors.csv`,
    csv: lines.join("\r\n"),
  };
}

export async function getImportDetail(actor: Actor, importId: string) {
  requirePermission(actor, "leads.import");
  const record = await loadImportRecord(importId);

  if (!record) throw new AppError("NOT_FOUND", "Import not found.");

  const errors = await db.leadImportRow.findMany({
    where: { importId, status: { in: ["FAILED", "DUPLICATE"] } },
    orderBy: { rowNumber: "asc" },
    take: 50,
    select: {
      rowNumber: true,
      status: true,
      reason: true,
      normalizedData: true,
    },
  });

  return { report: reportFromRecord(record, errorRows(errors)) };
}

export async function getImportMappingDefaults(actor: Actor, importId: string) {
  requirePermission(actor, "leads.import");
  const record = await db.leadImport.findUnique({
    where: { id: importId },
    select: { headers: true, mapping: true, status: true },
  });

  if (!record) throw new AppError("NOT_FOUND", "Import not found.");

  const headers = Array.isArray(record.headers)
    ? record.headers.map((header) => String(header))
    : [];

  return {
    headers,
    mapping: record.mapping ? normaliseMapping(record.mapping) : autoMapHeaders(headers),
    status: record.status,
  };
}

export type { DuplicateStrategy };
