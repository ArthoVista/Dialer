"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";

import { ImportReportCard } from "@/components/leads/import-report";
import { Button } from "@/components/ui/button";
import {
  configureImportAction,
  processImportAction,
} from "@/lib/actions/lead-imports";
import { LEAD_PRIORITIES, LEAD_PRIORITY_LABELS, LEAD_STATUSES, LEAD_STATUS_LABELS } from "@/lib/leads/constants";
import {
  IMPORT_FIELDS,
  IMPORT_FIELD_LABELS,
  type ImportField,
} from "@/lib/leads/import/mapping";
import type {
  ImportOptions,
  ImportReport,
  ImportUploadResult,
  ImportValidationSummary,
} from "@/lib/leads/import/types";
import type { LeadPriority, LeadStatus } from "@/lib/generated/prisma/enums";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

interface ImportWizardProps {
  sources: Array<{ id: string; name: string }>;
  teams: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string; email: string; teamId: string }>;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const requiredMapping = (mapping: Record<ImportField, number | null>) =>
  mapping.phone !== null &&
  (mapping.fullName !== null || mapping.firstName !== null);

export function ImportWizard({ sources, teams, agents }: ImportWizardProps) {
  const router = useRouter();
  const [uploading, setUploading] = React.useState(false);
  const [pending, setPending] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [upload, setUpload] = React.useState<ImportUploadResult | null>(null);
  const [fileMeta, setFileMeta] = React.useState<{ name: string; size: number } | null>(null);
  const [mapping, setMapping] = React.useState<Record<ImportField, number | null> | null>(null);
  const [summary, setSummary] = React.useState<ImportValidationSummary | null>(null);
  const [report, setReport] = React.useState<ImportReport | null>(null);
  const [dragging, setDragging] = React.useState(false);

  const [sourceId, setSourceId] = React.useState(sources[0]?.id ?? "");
  const [defaultStatus, setDefaultStatus] = React.useState<LeadStatus>("NEW");
  const [defaultPriority, setDefaultPriority] = React.useState<LeadPriority>("MEDIUM");
  const [teamId, setTeamId] = React.useState("");
  const [agentId, setAgentId] = React.useState("");
  const [duplicateStrategy, setDuplicateStrategy] = React.useState<"SKIP" | "ALLOW">("SKIP");

  const visibleAgents = teamId ? agents.filter((agent) => agent.teamId === teamId) : agents;

  function reset() {
    setUpload(null);
    setFileMeta(null);
    setMapping(null);
    setSummary(null);
    setReport(null);
    setError(null);
  }

  async function uploadFile(file: File) {
    setError(null);

    if (!/\.(csv|xlsx)$/i.test(file.name)) {
      setError("Choose a .csv or .xlsx file. Legacy .xls files are not supported.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("Use a file of 5 MB or smaller.");
      return;
    }

    setUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/leads/import/parse", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as ImportUploadResult & { error?: string };

      if (!response.ok) {
        setError(payload.error ?? "The file could not be read.");
        return;
      }

      setUpload(payload);
      setFileMeta({ name: file.name, size: file.size });
      setMapping(payload.autoMapping);
      setSummary(null);
    } catch {
      setError("The file could not be uploaded. Try again.");
    } finally {
      setUploading(false);
    }
  }

  function options(): ImportOptions {
    return {
      sourceId,
      defaultStatus,
      defaultPriority,
      targetTeamId: teamId || undefined,
      targetAgentId: agentId || undefined,
      duplicateStrategy,
    };
  }

  function changeOption() {
    setSummary(null);
  }

  async function validate() {
    if (!upload || !mapping) return;

    if (!sourceId) {
      setError("Choose a lead source.");
      return;
    }

    setPending("validate");
    setError(null);

    try {
      const result = await configureImportAction(upload.importId, mapping, options());

      if (!result.ok || !result.summary) {
        setError(result.message ?? "Validation failed.");
        return;
      }

      setSummary(result.summary);
    } finally {
      setPending(null);
    }
  }

  async function startImport() {
    if (!upload) return;
    setPending("process");
    setError(null);

    try {
      const result = await processImportAction(upload.importId);

      if (!result.ok || !result.report) {
        setError(result.message ?? "The import failed.");
        return;
      }

      setReport(result.report);
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  if (report) {
    return (
      <div className="space-y-4 px-5 py-4">
        <div className="flex items-center gap-2 rounded-lg border border-success/20 bg-success/10 px-3 py-2 text-[13px] text-success">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          Import finished. Review the counts and download problem rows if needed.
        </div>
        <ImportReportCard report={report} onReset={reset} />
      </div>
    );
  }

  return (
    <div className="space-y-5 px-5 py-4">
      <ol className="flex flex-wrap gap-2 text-xs">
        {[
          ["1", "Upload"],
          ["2", "Map columns"],
          ["3", "Validate"],
          ["4", "Import"],
        ].map(([number, label]) => (
          <li key={number} className="flex items-center gap-1.5 text-muted-foreground">
            <span className="grid size-5 place-items-center rounded-full border border-border bg-surface text-[10px] font-semibold">{number}</span>
            {label}
          </li>
        ))}
      </ol>

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      ) : null}

      {!upload ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files[0];
            if (file) void uploadFile(file);
          }}
          className={`rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
            dragging ? "border-accent bg-accent/5" : "border-border bg-background/60"
          }`}
        >
          <FileSpreadsheet aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">Drop a CSV or XLSX file here</p>
          <p className="mt-1 text-xs text-muted-foreground">Up to 5 MB and 3,000 rows. Legacy .xls is not supported.</p>
          <div className="mt-4">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-input bg-surface px-3.5 py-2 text-sm font-medium shadow-panel hover:bg-secondary">
              {uploading ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Upload aria-hidden="true" className="size-4" />}
              {uploading ? "Reading file…" : "Choose file"}
              <input
                type="file"
                accept=".csv,.xlsx"
                className="sr-only"
                disabled={uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadFile(file);
                }}
              />
            </label>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet aria-hidden="true" className="size-4 text-muted-foreground" />
              <div>
                <p className="text-[13px] font-medium">{fileMeta?.name ?? "Uploaded file"}</p>
                <p className="text-xs text-muted-foreground">
                  {fileMeta ? formatSize(fileMeta.size) : ""} · {upload.totalRows} data rows · {upload.headers.length} columns
                </p>
              </div>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={reset}>Replace file</Button>
          </div>

          <section>
            <h3 className="text-sm font-semibold">Preview</h3>
            <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-border">
              <table className="min-w-full text-left text-xs">
                <thead className="sticky top-0 bg-muted">
                  <tr>
                    <th className="px-2 py-2 font-medium">Row</th>
                    {upload.headers.map((header, index) => (
                      <th key={`${header}-${index}`} className="px-2 py-2 font-medium whitespace-nowrap">{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {upload.preview.map((row) => (
                    <tr key={row.rowNumber}>
                      <td className="px-2 py-1.5 text-muted-foreground">{row.rowNumber}</td>
                      {upload.headers.map((_, index) => (
                        <td key={index} className="max-w-[220px] truncate px-2 py-1.5 text-muted-foreground">
                          {row.values[index] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h3 className="text-sm font-semibold">Column mapping</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">Name and phone are required. Auto-mapping is only a suggestion; check it before validation.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_FIELDS.map((field) => (
                <div key={field}>
                  <label htmlFor={`map-${field}`} className="mb-1 block text-xs font-medium">
                    {IMPORT_FIELD_LABELS[field]}
                    {field === "phone" || field === "fullName" ? <span className="text-destructive"> *</span> : null}
                  </label>
                  <select
                    id={`map-${field}`}
                    value={mapping?.[field] ?? ""}
                    onChange={(event) => {
                      const value = event.target.value === "" ? null : Number(event.target.value);
                      setMapping((current) => current ? { ...current, [field]: value } : current);
                      setSummary(null);
                    }}
                    className={selectClassName}
                  >
                    <option value="">Not mapped</option>
                    {upload.headers.map((header, index) => (
                      <option key={`${header}-${index}`} value={index}>{header}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="text-sm font-semibold">Import options</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="import-source" className="mb-1 block text-xs font-medium">Lead source <span className="text-destructive">*</span></label>
                <select
                  id="import-source"
                  value={sourceId}
                  onChange={(event) => { setSourceId(event.target.value); changeOption(); }}
                  className={selectClassName}
                >
                  <option value="">Choose a source</option>
                  {sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="import-status" className="mb-1 block text-xs font-medium">Default status</label>
                <select id="import-status" value={defaultStatus} onChange={(event) => { setDefaultStatus(event.target.value as LeadStatus); changeOption(); }} className={selectClassName}>
                  {LEAD_STATUSES.map((status) => <option key={status} value={status}>{LEAD_STATUS_LABELS[status]}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="import-priority" className="mb-1 block text-xs font-medium">Default priority</label>
                <select id="import-priority" value={defaultPriority} onChange={(event) => { setDefaultPriority(event.target.value as LeadPriority); changeOption(); }} className={selectClassName}>
                  {LEAD_PRIORITIES.map((priority) => <option key={priority} value={priority}>{LEAD_PRIORITY_LABELS[priority]}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="import-team" className="mb-1 block text-xs font-medium">Target team</label>
                <select id="import-team" value={teamId} onChange={(event) => { setTeamId(event.target.value); setAgentId(""); changeOption(); }} className={selectClassName}>
                  <option value="">Unassigned</option>
                  {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="import-agent" className="mb-1 block text-xs font-medium">Target agent</label>
                <select
                  id="import-agent"
                  value={agentId}
                  onChange={(event) => {
                    setAgentId(event.target.value);
                    const agent = agents.find((item) => item.id === event.target.value);
                    if (agent?.teamId) setTeamId(agent.teamId);
                    changeOption();
                  }}
                  className={selectClassName}
                >
                  <option value="">Team queue</option>
                  {visibleAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.email}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="import-duplicates" className="mb-1 block text-xs font-medium">Duplicate handling</label>
                <select id="import-duplicates" value={duplicateStrategy} onChange={(event) => { setDuplicateStrategy(event.target.value as "SKIP" | "ALLOW"); changeOption(); }} className={selectClassName}>
                  <option value="SKIP">Skip duplicates (recommended)</option>
                  <option value="ALLOW">Create separate leads and record the override</option>
                </select>
              </div>
            </div>
            <div className="mt-3">
              <Button type="button" variant="accent" onClick={() => void validate()} disabled={pending !== null || !requiredMapping(mapping ?? {} as Record<ImportField, number | null>)}>
                {pending === "validate" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                Validate rows
              </Button>
            </div>
          </section>

          {summary ? (
            <section className="rounded-xl border border-border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Validation result</h3>
                <span className="text-xs text-muted-foreground">Row numbers refer to the original file.</span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Total rows", summary.totalRows],
                  ["Ready to import", summary.validRows],
                  ["Duplicates", summary.duplicateRows],
                  ["Invalid", summary.invalidRows],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-border bg-surface px-3 py-2">
                    <dt className="text-[11px] text-muted-foreground">{label}</dt>
                    <dd className="text-lg font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>

              {summary.errors.length > 0 ? (
                <div className="mt-3 max-h-44 overflow-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-muted">
                      <tr><th className="px-3 py-2 font-medium">Row</th><th className="px-3 py-2 font-medium">Reason</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {summary.errors.map((row) => (
                        <tr key={row.rowNumber}><td className="px-3 py-1.5 text-muted-foreground">{row.rowNumber}</td><td className="px-3 py-1.5">{row.reason}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="button" onClick={() => void startImport()} disabled={pending === "process" || summary.validRows === 0}>
                  {pending === "process" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Upload aria-hidden="true" />}
                  Import {summary.validRows} lead{summary.validRows === 1 ? "" : "s"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {duplicateStrategy === "SKIP"
                    ? "Duplicate rows will be skipped and recorded."
                    : "Duplicate rows will create new leads and record the override."}
                </p>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
