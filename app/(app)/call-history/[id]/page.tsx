import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { RecordingPlayer } from "@/components/recordings/recording-player";
import { Panel } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { describeRecordingState } from "@/lib/recordings/presentation";
import { getCallDetail } from "@/lib/services/calls/call-history";
import { requireUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export const metadata: Metadata = {
  title: "Call details",
};

export default async function CallDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireUser();
  const { id } = await params;

  let call;
  try {
    call = await getCallDetail(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={call.leadName ?? call.manualNumber ?? "Call details"}
        description="One persisted call record. Provider credentials and raw payloads are never shown."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/call-history">Back to call history</Link>
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Call summary">
          <dl className="divide-y divide-border/80 px-5 text-[13px]">
            {[
              ["Status", call.statusLabel],
              ["Direction", call.direction === "INBOUND" ? "Inbound" : "Outbound"],
              ["Agent", call.agentName ?? "—"],
              ["Campaign", call.campaignName ?? "—"],
              ["Lead", call.leadName ?? call.manualNumber ?? "—"],
              ["Provider reference", call.providerCallId ?? "—"],
              ["Recorded", call.isTestCall ? "Test call" : "Regular call"],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium text-foreground">{value}</dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Recording</dt>
              <dd className="font-medium text-foreground">
                {call.recordings.length === 0
                  ? "Not recorded"
                  : `${call.recordings.length} recording${call.recordings.length === 1 ? "" : "s"}`}
              </dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Outcome">
          <dl className="divide-y divide-border/80 px-5 text-[13px]">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Disposition</dt>
              <dd className="font-medium text-foreground">
                {call.dispositionLabel ? <Badge variant="info">{call.dispositionLabel}</Badge> : "Not submitted yet"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Notes</dt>
              <dd className="text-right font-medium text-foreground">{call.dispositionNotes ?? "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Disposition by</dt>
              <dd className="font-medium text-foreground">
                {call.dispositionByName ?? "—"}
                {call.dispositionAt ? (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {formatDateTime(call.dispositionAt)}
                  </span>
                ) : null}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Failure reason</dt>
              <dd className="font-medium text-foreground">{call.failureReason ?? "—"}</dd>
            </div>
          </dl>
        </Panel>
      </div>

      <Panel
        title="Recording"
        description="Audio is stored privately. Each play or download is authorized and audited."
      >
        {call.recordings.length === 0 ? (
          <p className="px-5 py-5 text-[13px] text-muted-foreground">
            No recording is available for this call.
          </p>
        ) : (
          <ul className="divide-y divide-border/80">
            {call.recordings.map((recording) => {
              const state = describeRecordingState(
                recording.status as Parameters<typeof describeRecordingState>[0],
                recording.failureReason,
              );
              return (
                <li key={recording.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Badge variant={state.tone}>{state.label}</Badge>
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {state.description}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDuration(recording.durationSeconds)} ·{" "}
                        {formatDateTime(
                          recording.availableAt ??
                            recording.recordedAt ??
                            recording.createdAt,
                        )}
                        {recording.retentionExpiresAt && recording.status === "AVAILABLE"
                          ? ` · expires ${formatDateTime(recording.retentionExpiresAt)}`
                          : null}
                      </p>
                    </div>
                    {state.playable && can(actor.role, "recordings.play") ? (
                      <RecordingPlayer
                        recordingId={recording.id}
                        durationSeconds={recording.durationSeconds}
                        downloadEnabled={can(actor.role, "recordings.download")}
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title="Timeline" description="Persisted timestamps only.">
        <ul className="divide-y divide-border/80 px-5">
          {call.timeline.map((t) => (
            <li key={`${t.label}-${t.at.toISOString()}`} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
              <span className="text-foreground">{t.label}</span>
              <span className="text-muted-foreground">{formatDateTime(t.at)}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Provider events" description="Event types and times only — no raw payloads.">
          {call.events.length === 0 ? (
            <p className="px-5 py-5 text-[13px] text-muted-foreground">No provider events recorded for this call.</p>
          ) : (
            <ul className="divide-y divide-border/80 px-5">
              {call.events.map((e, i) => (
                <li key={`${e.eventType}-${i}`} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                  <span className="text-foreground">{e.eventType}</span>
                  <span className="text-muted-foreground">{formatDateTime(e.receivedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Linked follow-ups">
          {call.followUps.length === 0 ? (
            <p className="px-5 py-5 text-[13px] text-muted-foreground">No follow-up is linked to this call.</p>
          ) : (
            <ul className="divide-y divide-border/80 px-5">
              {call.followUps.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                  <span className="text-foreground">{f.type.replaceAll("_", " ").toLowerCase()}</span>
                  <span className="text-muted-foreground">
                    {formatDateTime(f.scheduledAt)} · {f.status.toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {call.leadId ? (
            <div className="border-t border-border/80 px-5 py-3">
              <Button asChild variant="outline" size="sm">
                <Link href={`/leads/${call.leadId}`}>Open lead</Link>
              </Button>
            </div>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}
