-- Stage 9: additive audit action for CSV report exports.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REPORT_EXPORTED';
