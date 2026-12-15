import Link from "next/link";
import { Download } from "lucide-react";

import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import type { ImportReport } from "@/lib/leads/import/types";

const statusTone = {
  UPLOADED: "neutral",
  MAPPED: "info",
  PROCESSING: "warning",
  COMPLETED: "success",
  FAILED: "danger",
} as const;

export function ImportReportCard({
  report,
  onReset,
}: {
  report: ImportReport;
  onReset?: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3">
        <div>
          <p className="text-[13px] font-semibold text-foreground">{report.fileName}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Uploaded by {report.uploadedBy} · {formatDateTime(report.createdAt)}
            {report.completedAt ? ` · completed ${formatDateTime(report.completedAt)}` : ""}
          </p>
        </div>
        <StatusBadge tone={statusTone[report.status]}>{report.status}</StatusBadge>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          ["Total rows", report.totalRows],
          ["Imported", report.importedRows],
          ["Skipped", report.skippedRows],
          ["Duplicates", report.duplicateRows],
          ["Failed", report.failedRows],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg border border-border bg-surface px-3 py-2.5">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-lg font-semibold text-foreground">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
        <p>Source: {report.sourceName ?? "—"}</p>
        <p>Team: {report.targetTeamName ?? "Unassigned"}</p>
        <p>Agent: {report.targetAgentName ?? "Team queue"}</p>
        <p>Duplicate handling: {report.duplicateStrategy}</p>
      </div>

      {report.errors.length > 0 ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-medium">Problem rows</p>
            <Button asChild variant="outline" size="sm">
              <Link href={`/api/leads/imports/${report.id}/errors`}>
                <Download aria-hidden="true" />
                Download error CSV
              </Link>
            </Button>
          </div>
          <div className="max-h-72 overflow-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Row</th>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Phone</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.errors.map((row) => (
                  <tr key={`${row.rowNumber}-${row.status}`}>
                    <td className="px-3 py-2 text-muted-foreground">{row.rowNumber}</td>
                    <td className="px-3 py-2">{row.name ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{row.phone ?? "—"}</td>
                    <td className="px-3 py-2">{row.status}</td>
                    <td className="px-3 py-2 text-muted-foreground">{row.reason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No problem rows.</p>
      )}

      {onReset ? (
        <Button type="button" variant="outline" onClick={onReset}>
          Import another file
        </Button>
      ) : null}
    </div>
  );
}
