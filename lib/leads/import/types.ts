import type {
  DuplicateStrategy,
  LeadImportRowStatus,
  LeadImportStatus,
  LeadPriority,
  LeadStatus,
} from "@/lib/generated/prisma/enums";
import type { ImportField } from "@/lib/leads/import/mapping";

export interface ImportOptions {
  sourceId: string;
  defaultStatus: LeadStatus;
  defaultPriority: LeadPriority;
  targetTeamId?: string;
  targetAgentId?: string;
  duplicateStrategy: DuplicateStrategy;
}

export interface ImportRowData {
  fullName: string;
  firstName: string;
  lastName?: string;
  phone: string;
  normalizedPhone: string;
  alternatePhone?: string;
  alternatePhoneNormalized?: string;
  email?: string;
  companyName?: string;
  businessName?: string;
  city?: string;
  state?: string;
  pincode?: string;
  address?: string;
  priority: LeadPriority;
  status: LeadStatus;
  description?: string;
  duplicateOfLeadId?: string;
  duplicateReason?: "PHONE" | "EMAIL" | "PHONE_AND_EMAIL";
}

export interface ImportValidationSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  errors: Array<{ rowNumber: number; reason: string }>;
}

export interface ImportErrorRow {
  rowNumber: number;
  status: LeadImportRowStatus;
  reason: string | null;
  name: string | null;
  phone: string | null;
  email: string | null;
}

export interface ImportReport {
  id: string;
  fileName: string;
  fileSize: number;
  status: LeadImportStatus;
  duplicateStrategy: DuplicateStrategy;
  uploadedBy: string;
  createdAt: Date;
  completedAt: Date | null;
  sourceName: string | null;
  targetTeamName: string | null;
  targetAgentName: string | null;
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  failedRows: number;
  duplicateRows: number;
  errors: ImportErrorRow[];
}

export interface ImportUploadResult {
  importId: string;
  headers: string[];
  preview: Array<{ rowNumber: number; values: string[] }>;
  totalRows: number;
  autoMapping: Record<ImportField, number | null>;
}

export interface ImportListRow {
  id: string;
  fileName: string;
  status: LeadImportStatus;
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  failedRows: number;
  duplicateRows: number;
  uploadedBy: string;
  createdAt: Date;
}
