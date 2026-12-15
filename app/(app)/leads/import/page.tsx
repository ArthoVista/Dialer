import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";

import { ImportWizard } from "@/components/leads/import-wizard";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import {
  getLeadAssignmentOptions,
  listActiveLeadSources,
  listLeadImports,
} from "@/lib/services/leads";

export const metadata: Metadata = { title: "Import leads" };

const tones = {
  UPLOADED: "neutral",
  MAPPED: "info",
  PROCESSING: "warning",
  COMPLETED: "success",
  FAILED: "danger",
} as const;

export default async function ImportLeadsPage() {
  const actor = await requireUser();

  if (!can(actor.role, "leads.import")) redirect("/leads");

  const [sources, assignment, imports] = await Promise.all([
    listActiveLeadSources(),
    getLeadAssignmentOptions(actor),
    listLeadImports(actor),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/leads"><ArrowLeft aria-hidden="true" />All leads</Link>
        </Button>
        <PageHeader
          title="Import leads"
          description="Upload, map, validate and import a CSV or XLSX file. Duplicates are skipped by default."
        />
      </div>

      <Panel title="New import" description="Files are parsed and stored as import rows before any lead is created.">
        <ImportWizard
          sources={sources.map((source) => ({ id: source.id, name: source.name }))}
          teams={assignment.teams}
          agents={assignment.agents}
        />
      </Panel>

      <Panel
        title="Recent imports"
        description="Retries continue only rows that were not imported. A completed file is never processed twice."
        bodyClassName="overflow-x-auto"
      >
        <Table>
          <caption className="sr-only">Recent lead imports</caption>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>File</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Rows</TableHead>
              <TableHead>Imported</TableHead>
              <TableHead>Duplicates</TableHead>
              <TableHead>Failed</TableHead>
              <TableHead>Uploaded by</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="w-24"><span className="sr-only">Report</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {imports.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="h-24 text-center text-[13px] text-muted-foreground">
                  No imports yet.
                </TableCell>
              </TableRow>
            ) : (
              imports.map((record) => (
                <TableRow key={record.id}>
                  <TableCell className="max-w-[240px] truncate font-medium">{record.fileName}</TableCell>
                  <TableCell><StatusBadge tone={tones[record.status]}>{record.status}</StatusBadge></TableCell>
                  <TableCell className="text-muted-foreground">{record.totalRows}</TableCell>
                  <TableCell className="text-muted-foreground">{record.importedRows}</TableCell>
                  <TableCell className="text-muted-foreground">{record.duplicateRows}</TableCell>
                  <TableCell className="text-muted-foreground">{record.failedRows}</TableCell>
                  <TableCell className="text-muted-foreground">{record.uploadedBy}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(record.createdAt)}</TableCell>
                  <TableCell>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/leads/import/${record.id}`}><Download aria-hidden="true" />Report</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}
