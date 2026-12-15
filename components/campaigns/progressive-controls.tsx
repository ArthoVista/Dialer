"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import {
  pauseExecutionAction,
  resumeExecutionAction,
  updateProgressiveConfigAction,
} from "@/lib/actions/progressive";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/shared/panel";
import type { ProgressiveRuleView } from "@/lib/services/progressive";

interface Props {
  campaignId: string;
  campaignStatus: string;
  initial: ProgressiveRuleView;
}

const inputCls =
  "mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export function ProgressiveManagerControls({ campaignId, campaignStatus, initial }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialingMode, setDialingMode] = useState(initial.dialingMode);
  const [selectionStrategy, setSelectionStrategy] = useState(initial.selectionStrategy);
  const [maxAttempts, setMaxAttempts] = useState(String(initial.maxAttempts));
  const [retryIntervalMinutes, setRetryIntervalMinutes] = useState(String(initial.retryIntervalMinutes));
  const [delayAfterCallSeconds, setDelayAfterCallSeconds] = useState(String(initial.delayAfterCallSeconds));
  const [maxConsecutiveAttempts, setMaxConsecutiveAttempts] = useState(String(initial.maxConsecutiveAttempts));
  const [dailyAttemptLimitPerLead, setDailyAttemptLimitPerLead] = useState(
    initial.dailyAttemptLimitPerLead == null ? "" : String(initial.dailyAttemptLimitPerLead),
  );
  const [allowAgentPause, setAllowAgentPause] = useState(initial.allowAgentPause);
  const [requireTelephonyReady, setRequireTelephonyReady] = useState(initial.requireTelephonyReady);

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

  return (
    <Panel title="Progressive configuration" description="Server-validated with safe limits. Pausing the campaign stops new reservations and new calls immediately; live phone calls are never cut by faking a hang-up.">
      <form
        className="space-y-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() =>
            updateProgressiveConfigAction({
              campaignId,
              dialingMode,
              selectionStrategy,
              maxAttempts: Number(maxAttempts),
              retryIntervalMinutes: Number(retryIntervalMinutes),
              delayAfterCallSeconds: Number(delayAfterCallSeconds),
              maxConsecutiveAttempts: Number(maxConsecutiveAttempts),
              dailyAttemptLimitPerLead: dailyAttemptLimitPerLead === "" ? null : Number(dailyAttemptLimitPerLead),
              allowAgentPause,
              requireTelephonyReady,
            }),
          );
        }}
      >
        {message ? <p className="text-sm text-emerald-700 dark:text-emerald-400">{message}</p> : null}
        {error ? (
          <p className="text-sm text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-muted-foreground">
            Dialing mode
            <select value={dialingMode} onChange={(e) => setDialingMode(e.target.value)} className={inputCls}>
              <option value="MANUAL">Manual only</option>
              <option value="PROGRESSIVE">Progressive</option>
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Lead selection
            <select value={selectionStrategy} onChange={(e) => setSelectionStrategy(e.target.value)} className={inputCls}>
              <option value="FIFO">FIFO (first added)</option>
              <option value="OLDEST_FIRST">Oldest first</option>
              <option value="NEWEST_FIRST">Newest first</option>
              <option value="PRIORITY_FIRST">Priority first</option>
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Max attempts per lead (1–20)
            <input type="number" min={1} max={20} value={maxAttempts} onChange={(e) => setMaxAttempts(e.target.value)} className={inputCls} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Min retry interval, minutes (1–10080)
            <input type="number" min={1} max={10080} value={retryIntervalMinutes} onChange={(e) => setRetryIntervalMinutes(e.target.value)} className={inputCls} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Delay after a call, seconds (0–3600)
            <input type="number" min={0} max={3600} value={delayAfterCallSeconds} onChange={(e) => setDelayAfterCallSeconds(e.target.value)} className={inputCls} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Max consecutive attempts (1–100)
            <input type="number" min={1} max={100} value={maxConsecutiveAttempts} onChange={(e) => setMaxConsecutiveAttempts(e.target.value)} className={inputCls} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Daily attempt limit per lead (optional, 1–50)
            <input type="number" min={1} max={50} value={dailyAttemptLimitPerLead} onChange={(e) => setDailyAttemptLimitPerLead(e.target.value)} className={inputCls} placeholder="No limit" />
          </label>
          <div className="flex items-end gap-5 pb-1">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowAgentPause} onChange={(e) => setAllowAgentPause(e.target.checked)} />
              Allow agents to pause
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={requireTelephonyReady} onChange={(e) => setRequireTelephonyReady(e.target.checked)} />
              Require telephony ready
            </label>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Always enforced: DND leads excluded, one active call per agent, explicit agent enrollment, no next lead during a call.
          Round-robin is not offered because the current assignment model has no rotation state.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Save settings
          </Button>
          {campaignStatus === "ACTIVE" ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => pauseExecutionAction(campaignId))}
            >
              Pause campaign execution
            </Button>
          ) : campaignStatus === "PAUSED" ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => resumeExecutionAction(campaignId))}
            >
              Resume campaign execution
            </Button>
          ) : null}
        </div>
      </form>
    </Panel>
  );
}
