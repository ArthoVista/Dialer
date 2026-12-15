"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pause, Play, PhoneCall, Square } from "lucide-react";

import {
  callReservedLeadAction,
  completeProgressiveCallAction,
  joinProgressiveAction,
  nextLeadAction,
  pauseProgressiveAction,
  releaseLeadAction,
  resumeProgressiveAction,
  stopProgressiveAction,
} from "@/lib/actions/progressive";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/shared/panel";
import type { ProgressiveGateView, ProgressiveSessionView } from "@/lib/services/progressive";

const DISPOSITIONS = [
  "INTERESTED",
  "NOT_INTERESTED",
  "CALLBACK_REQUESTED",
  "NO_ANSWER",
  "BUSY",
  "WRONG_NUMBER",
  "NOT_REACHABLE",
  "CONVERTED",
  "OTHER",
] as const;

interface CampaignOption {
  id: string;
  name: string;
  campaignCode: string;
}

interface Props {
  session: ProgressiveSessionView | null;
  gate: ProgressiveGateView;
  campaigns: CampaignOption[];
  presenceStatus: string;
}

function statusVariant(status: string) {
  if (status === "CALL_ACTIVE" || status === "LEAD_RESERVED") return "success" as const;
  if (status === "PAUSED" || status === "WAITING" || status === "DISPOSITION_REQUIRED") return "warning" as const;
  if (status === "STOPPED" || status === "ERROR") return "destructive" as const;
  return "info" as const;
}

export function ProgressivePanel({ session, gate, campaigns, presenceStatus }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(campaigns[0]?.id ?? "");
  const [disposition, setDisposition] = useState<string>("INTERESTED");
  const [notes, setNotes] = useState("");
  const [callbackAt, setCallbackAt] = useState("");

  async function run(fn: () => Promise<{ ok: boolean; message?: string }>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (res.ok) {
        setMessage(res.message ?? null);
        router.refresh();
      } else {
        setError(res.message ?? "Something went wrong.");
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const lead = session?.currentLead ?? null;
  const needsDisposition = session?.status === "DISPOSITION_REQUIRED";

  return (
    <Panel title="Progressive dialing" description="One lead at a time. A lead is reserved only for you; no call is placed automatically unless every safety gate passes.">
      <div className="space-y-4 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant={gate.mode === "REAL_CALLING" ? "success" : "warning"}>
            {gate.mode === "REAL_CALLING" ? "Real progressive calling" : "Preview mode — no automatic calls"}
          </Badge>
          <Badge variant="outline">Presence: {presenceStatus.replace(/_/g, " ")}</Badge>
          {session ? (
            <Badge variant={statusVariant(session.status)}>{session.status.replace(/_/g, " ")}</Badge>
          ) : (
            <Badge variant="outline">Not joined</Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {gate.mode === "REAL_CALLING"
              ? "All gate checks pass."
              : gate.blockers[0] ?? "Automatic calling is currently disabled."}
          </span>
        </div>

        {message ? <p className="text-sm text-emerald-700 dark:text-emerald-400">{message}</p> : null}
        {error ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p> : null}

        {!session ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="prog-campaign">
              Campaign
              <select
                id="prog-campaign"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                className="mt-1 block w-64 rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.campaignCode})
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              disabled={busy || !selected}
              onClick={() => run(() => joinProgressiveAction(selected))}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
              Join campaign
            </Button>
            {campaigns.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No active progressive campaign is assigned to you yet. Ask your manager to assign you and set the campaign to Progressive.
              </p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm">
              <span className="font-medium">{session.campaignName}</span>
              <span className="text-muted-foreground"> · Attempts today: {session.attemptsToday}</span>
            </p>

            {lead ? (
              <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
                <p className="font-medium">
                  {lead.fullName}
                  {lead.companyName ? <span className="text-muted-foreground"> · {lead.companyName}</span> : null}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {lead.phone} · Lead status {lead.leadStatus.replace(/_/g, " ")}
                  {lead.expiresAt
                    ? ` · Reserved until ${new Date(lead.expiresAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`
                    : ""}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Reserved for you only. It is not dialed yet.
                  {gate.mode !== "REAL_CALLING" ? " Automatic calling is off, so this is preview only." : ""}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {session.status === "CALL_ACTIVE"
                  ? "A call is in progress. The next lead will not be prepared until this call ends."
                  : session.status === "PAUSED"
                    ? "Paused. Resume when you are ready for the next lead."
                    : "No lead reserved right now."}
              </p>
            )}

            {needsDisposition ? (
              <div className="space-y-2 rounded-md border border-border p-3">
                <p className="text-sm font-medium">Record the call outcome</p>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Outcome
                    <select
                      value={disposition}
                      onChange={(e) => setDisposition(e.target.value)}
                      className="mt-1 block rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      {DISPOSITIONS.map((d) => (
                        <option key={d} value={d}>{d.replace(/_/g, " ")}</option>
                      ))}
                    </select>
                  </label>
                  {disposition === "CALLBACK_REQUESTED" ? (
                    <label className="text-xs font-medium text-muted-foreground">
                      Callback at
                      <input
                        type="datetime-local"
                        value={callbackAt}
                        onChange={(e) => setCallbackAt(e.target.value)}
                        className="mt-1 block rounded-md border border-input bg-background px-3 py-2 text-sm"
                      />
                    </label>
                  ) : null}
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(() =>
                        completeProgressiveCallAction(session.id, {
                          disposition,
                          notes: notes || null,
                          callbackAt: callbackAt
                            ? new Date(callbackAt).toISOString()
                            : null,
                        }),
                      )
                    }
                  >
                    Save outcome
                  </Button>
                </div>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notes (optional)"
                  rows={2}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || session.status === "PAUSED" || session.status === "CALL_ACTIVE" || session.status === "CALL_INITIATING" || Boolean(lead)}
                onClick={() => run(() => nextLeadAction(session.id))}
              >
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                Get next lead
              </Button>
              <Button
                type="button"
                disabled={busy || !lead}
                onClick={() => run(() => callReservedLeadAction(session.id))}
              >
                <PhoneCall className="mr-2 h-4 w-4" aria-hidden />
                {gate.mode === "REAL_CALLING" ? "Call reserved lead" : "Preview — calling is off"}
              </Button>
              {lead?.reservationId ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run(() => releaseLeadAction(lead.reservationId as string))}
                >
                  Release lead
                </Button>
              ) : null}
              {session.status === "PAUSED" ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run(() => resumeProgressiveAction(session.id))}
                >
                  <Play className="mr-2 h-4 w-4" aria-hidden /> Resume
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run(() => pauseProgressiveAction(session.id))}
                >
                  <Pause className="mr-2 h-4 w-4" aria-hidden /> Pause
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => stopProgressiveAction(session.id))}
              >
                <Square className="mr-2 h-4 w-4" aria-hidden /> Stop session
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Joining does not change your presence. Set your presence to Available before getting a lead.
            </p>
          </div>
        )}
      </div>
    </Panel>
  );
}
