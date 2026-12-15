"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Delete,
  Loader2,
  Phone,
  PhoneCall,
  RefreshCw,
  Search,
} from "lucide-react";

import {
  getDialerLeadAction,
  initiateManualCallAction,
  refreshDialerCallAction,
  searchDialerLeadsAction,
  submitDispositionAction,
} from "@/lib/actions/dialer";
import { updatePresenceAction } from "@/lib/actions/presence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/shared/panel";
import {
  STATUS_LABELS,
  manualStatusTargets,
  type AgentStatusValue,
} from "@/lib/presence/transitions";
import type {
  CallView,
  DialerGateView,
  DialerLeadDetails,
  DialerLeadSummary,
} from "@/lib/services/telephony/manual-call-service";
import { cn } from "@/lib/utils";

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

const TERMINAL = ["COMPLETED", "FAILED", "BUSY", "NO_ANSWER", "CANCELED"];

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number | null): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

interface Props {
  agentName: string;
  agentRole: string;
  presenceStatus: AgentStatusValue;
  gate: DialerGateView;
  activeCall: CallView | null;
  latestCall: CallView | null;
  preselectedLeadId: string | null;
  preselectedCampaignId: string | null;
}

export function DialerWorkspace({
  agentName,
  agentRole,
  presenceStatus,
  gate,
  activeCall,
  latestCall,
  preselectedLeadId,
  preselectedCampaignId,
}: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DialerLeadSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [details, setDetails] = useState<DialerLeadDetails | null>(null);
  const [number, setNumber] = useState("");
  const [useAlternate, setUseAlternate] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentCall, setCurrentCall] = useState<CallView | null>(activeCall);
  const [dispCall, setDispCall] = useState<CallView | null>(
    latestCall && TERMINAL.includes(latestCall.status) ? latestCall : null,
  );
  const [disposition, setDisposition] = useState<string>("INTERESTED");
  const [dispNotes, setDispNotes] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [savingDisp, setSavingDisp] = useState(false);
  const [presenceBusy, setPresenceBusy] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadLead = useCallback(async (leadId: string) => {
    const res = await getDialerLeadAction(leadId);
    if (res.ok && res.details) {
      setDetails(res.details);
      setNumber(res.details.lead.phone.replace(/\D/g, "").replace(/^91/, ""));
      setUseAlternate(false);
      setError(null);
    } else {
      setDetails(null);
      setError(res.message ?? "Lead not found.");
    }
  }, []);

  const preselectedLoaded = useRef<string | null>(null);
  useEffect(() => {
    if (preselectedLeadId && preselectedLoaded.current !== preselectedLeadId) {
      preselectedLoaded.current = preselectedLeadId;
      queueMicrotask(() => void loadLead(preselectedLeadId));
    }
  }, [preselectedLeadId, loadLead]);

  // Poll persisted state while a call is active. No fabricated timer.
  useEffect(() => {
    if (!currentCall || TERMINAL.includes(currentCall.status)) return;
    const timer = setInterval(() => router.refresh(), 15000);
    return () => clearInterval(timer);
  }, [currentCall, router]);

  const onSearch = (value: string) => {
    setQuery(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      const res = await searchDialerLeadsAction(value);
      setResults(res.ok ? res.leads : []);
      setSearching(false);
    }, 300);
  };

  const pressDigit = (d: string) => {
    setNumber((n) => (n + d).slice(0, 15));
    setError(null);
  };

  const destinationDisplay = number
    ? number.startsWith("91") && number.length === 12
      ? `+91 ${number.slice(2, 7)} ${number.slice(7)}`
      : number.startsWith("+")
        ? number
        : `+91 ${number}`
    : "No number entered";

  const digitsOnly = number.replace(/\D/g, "");
  const national = digitsOnly.startsWith("91") && digitsOnly.length === 12
    ? digitsOnly.slice(2)
    : digitsOnly;
  const validIndian = /^[6-9]\d{9}$/.test(national);
  const isDnd = details?.lead.status === "DND";

  const canCall =
    gate.ready &&
    presenceStatus === "AVAILABLE" &&
    validIndian &&
    !isDnd &&
    !currentCall &&
    !details?.lead.status?.includes("DND");

  const placeCall = async () => {
    setPlacing(true);
    setError(null);
    setMessage(null);
    const res = await initiateManualCallAction({
      leadId: details?.lead.id ?? null,
      campaignId: preselectedCampaignId,
      destinationNumber: details ? null : `+91${national}`,
      useAlternatePhone: details ? useAlternate : false,
    });
    setPlacing(false);
    setConfirming(false);
    if (res.ok && res.call) {
      setCurrentCall(res.call);
      setMessage(res.message ?? "Exotel accepted the request.");
      router.refresh();
    } else {
      setError(res.message ?? "The call could not be placed.");
    }
  };

  const refreshStatus = async () => {
    if (!currentCall) return;
    const res = await refreshDialerCallAction(currentCall.id);
    if (res.ok && res.call) {
      setCurrentCall(res.call);
      if (TERMINAL.includes(res.call.status)) {
        setDispCall(res.call);
      }
      router.refresh();
    } else if (res.message) {
      setError(res.message);
    }
  };

  const saveDisposition = async () => {
    if (!dispCall) return;
    setSavingDisp(true);
    setError(null);
    const res = await submitDispositionAction(dispCall.id, {
      disposition,
      notes: dispNotes || null,
      callbackAt:
        disposition === "CALLBACK_REQUESTED" && callbackAt
          ? new Date(callbackAt).toISOString()
          : null,
    });
    setSavingDisp(false);
    if (res.ok && res.call) {
      setDispCall(res.call);
      setMessage(res.message ?? "Disposition saved.");
      router.refresh();
    } else {
      setError(res.message ?? "Disposition could not be saved.");
    }
  };

  const changePresence = async (next: AgentStatusValue) => {
    setPresenceBusy(true);
    const res = await updatePresenceAction(next);
    setPresenceBusy(false);
    if (res.ok) {
      router.refresh();
    } else if (res.message) {
      setError(res.message);
    }
  };

  const gateLabel = !gate.configured
    ? "NOT CONFIGURED"
    : !gate.manualCallingEnabled
      ? "CALLING DISABLED"
      : gate.ready
        ? "READY"
        : "INCOMPLETE SETUP";

  return (
    <div className="space-y-6">
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {message ? (
        <div role="status" className="rounded-lg border border-emerald-600/30 bg-emerald-600/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
          {message}
        </div>
      ) : null}

      <Panel
        title="Agent and telephony status"
        description="Telephony readiness is separate from application presence. Signed in does not mean connected."
      >
        <div className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm">
          <span className="font-medium">{agentName}</span>
          <span className="text-muted-foreground">{agentRole}</span>
          <Badge variant={presenceStatus === "AVAILABLE" ? "success" : "outline"}>
            Presence: {STATUS_LABELS[presenceStatus]}
          </Badge>
          <Badge
            variant={
              gateLabel === "READY"
                ? "success"
                : gateLabel === "NOT CONFIGURED"
                  ? "destructive"
                  : "warning"
            }
          >
            Telephony: {gateLabel}
          </Badge>
          <span className="flex flex-wrap items-center gap-2">
            {manualStatusTargets(presenceStatus).map((target) => (
              <Button
                key={target}
                type="button"
                variant="outline"
                size="sm"
                disabled={presenceBusy}
                onClick={() => void changePresence(target)}
              >
                Set {STATUS_LABELS[target]}
              </Button>
            ))}
          </span>
        </div>
        {!gate.configured ? (
          <p className="border-t border-border/80 px-5 py-3 text-sm text-muted-foreground">
            Exotel credentials are not set on this server. Missing variables:{" "}
            {gate.missingVariables.join(", ")}. Calls are blocked until an
            administrator configures the account.
          </p>
        ) : !gate.manualCallingEnabled ? (
          <p className="border-t border-border/80 px-5 py-3 text-sm text-muted-foreground">
            Manual calling is disabled. An administrator must enable{" "}
            <code>EXOTEL_MANUAL_CALLING_ENABLED</code> after account verification.
          </p>
        ) : !gate.ready ? (
          <p className="border-t border-border/80 px-5 py-3 text-sm text-muted-foreground">
            Setup is incomplete: caller ID{" "}
            {gate.callerIdConfigured ? "is set" : "is missing"}, agent number{" "}
            {gate.agentFromConfigured ? "is set" : "is missing"}, callback URL{" "}
            {gate.callbackConfigured ? "is set" : "is missing"}
            {!gate.withinCallingWindow ? ", and the calling window is closed (Asia/Kolkata)" : ""}.
          </p>
        ) : null}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_minmax(0,3fr)]">
        <Panel
          title="Select a lead"
          description="Search only shows leads you are allowed to see."
        >
          <div className="space-y-3 px-5 py-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => onSearch(e.target.value)}
                placeholder="Name, phone, email or company"
                className="pl-9"
                aria-label="Search leads"
              />
              {searching ? (
                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
              ) : null}
            </div>
            {results.length > 0 ? (
              <ul className="divide-y divide-border/70">
                {results.map((lead) => (
                  <li key={lead.id}>
                    <button
                      type="button"
                      className={cn(
                        "w-full px-2 py-2.5 text-left hover:bg-muted/50",
                        details?.lead.id === lead.id && "bg-muted/70",
                      )}
                      onClick={() => void loadLead(lead.id)}
                    >
                      <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                        {lead.fullName}
                        <span className="text-muted-foreground">{lead.phone}</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {lead.companyName ?? "No company"} · {lead.status}
                        {lead.assignedToName ? ` · ${lead.assignedToName}` : ""}
                        {lead.lastContactedAt
                          ? ` · last contacted ${formatTime(lead.lastContactedAt)}`
                          : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : query.trim().length >= 2 && !searching ? (
              <p className="text-sm text-muted-foreground">No leads match in your scope.</p>
            ) : null}

            {details ? (
              <div className="space-y-2 border-t border-border/80 pt-4 text-sm">
                <p className="font-semibold">{details.lead.fullName}</p>
                <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-muted-foreground">
                  <dt>Phone</dt>
                  <dd className="text-foreground">{details.lead.phone}</dd>
                  {details.lead.alternatePhone ? (
                    <>
                      <dt>Alternate</dt>
                      <dd className="text-foreground">
                        {details.lead.alternatePhone}
                        <label className="ml-3 inline-flex items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            checked={useAlternate}
                            onChange={(e) => setUseAlternate(e.target.checked)}
                          />
                          Call this number
                        </label>
                      </dd>
                    </>
                  ) : null}
                  <dt>Email</dt>
                  <dd className="text-foreground">{details.lead.email ?? "—"}</dd>
                  <dt>Company</dt>
                  <dd className="text-foreground">{details.lead.companyName ?? "—"}</dd>
                  <dt>Source</dt>
                  <dd className="text-foreground">{details.lead.sourceName}</dd>
                  <dt>CRM status</dt>
                  <dd className="text-foreground">{details.lead.status}</dd>
                  <dt>Assigned to</dt>
                  <dd className="text-foreground">{details.lead.assignedToName ?? "Unassigned"}</dd>
                </dl>
                {isDnd ? (
                  <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">
                    This lead is marked Do Not Call (DND). Calls are blocked.
                  </p>
                ) : null}
                {details.lead.description ? (
                  <p className="text-muted-foreground">{details.lead.description}</p>
                ) : null}
                {details.recentNotes.length > 0 ? (
                  <div>
                    <p className="font-medium">Latest notes</p>
                    <ul className="mt-1 space-y-1 text-muted-foreground">
                      {details.recentNotes.map((n) => (
                        <li key={n.id}>
                          {n.body}{" "}
                          <span className="text-xs">({formatTime(n.createdAt)})</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {details.previousCalls.length > 0 ? (
                  <div>
                    <p className="font-medium">Previous calls</p>
                    <ul className="mt-1 space-y-1 text-muted-foreground">
                      {details.previousCalls.map((c) => (
                        <li key={c.id}>
                          {c.statusLabel} · {formatTime(c.startedAt ?? c.createdAt)} ·
                          duration {formatDuration(c.durationSeconds)}
                          {c.dispositionLabel ? ` · ${c.dispositionLabel}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </Panel>

        <Panel
          title="Dial pad"
          description="Phone-bridge call: your phone rings first, then Exotel calls the customer. This is not browser audio."
        >
          <div className="space-y-4 px-5 py-4">
            <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-center">
              <p className="text-lg font-semibold tracking-wide" aria-live="polite">
                {destinationDisplay}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {details
                  ? `Calling ${details.lead.fullName}${useAlternate ? " (alternate number)" : ""}`
                  : "Manual number"}
                {preselectedCampaignId ? " · from campaign" : ""}
              </p>
            </div>

            <div className="mx-auto grid w-fit grid-cols-3 gap-2" role="group" aria-label="Dial pad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <Button key={d} type="button" variant="outline" className="h-12 w-16 text-lg" onClick={() => pressDigit(d)}>
                  {d}
                </Button>
              ))}
              <Button
                type="button"
                variant="outline"
                className="h-12 w-16 text-xs"
                disabled={!number}
                onClick={() => { setNumber(""); setError(null); }}
              >
                Clear
              </Button>
              <Button type="button" variant="outline" className="h-12 w-16 text-lg" onClick={() => pressDigit("0")}>
                0
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-12 w-16"
                disabled={!number}
                aria-label="Backspace"
                onClick={() => setNumber((n) => n.slice(0, -1))}
              >
                <Delete className="h-5 w-5" />
              </Button>
            </div>

            {!confirming ? (
              <Button
                type="button"
                className="w-full"
                disabled={!canCall || placing}
                onClick={() => setConfirming(true)}
              >
                <PhoneCall className="mr-2 h-4 w-4" />
                Call Now
              </Button>
            ) : (
              <div className="space-y-2 rounded-lg border border-border px-4 py-3 text-sm">
                <p>
                  Call <strong>{destinationDisplay}</strong>
                  {details ? ` (${details.lead.fullName})` : ""}?
                </p>
                <div className="flex gap-2">
                  <Button type="button" className="flex-1" disabled={placing} onClick={() => void placeCall()}>
                    {placing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Phone className="mr-2 h-4 w-4" />}
                    Confirm call
                  </Button>
                  <Button type="button" variant="outline" className="flex-1" disabled={placing} onClick={() => setConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
            <ul className="space-y-1 text-xs text-muted-foreground">
              {!gate.configured && <li>Blocked: telephony is not configured on this server.</li>}
              {gate.configured && !gate.manualCallingEnabled && <li>Blocked: manual calling is disabled by the administrator gate.</li>}
              {presenceStatus !== "AVAILABLE" && <li>Blocked: set your presence to Available first.</li>}
              {isDnd && <li>Blocked: this lead is marked Do Not Call.</li>}
              {currentCall && <li>Blocked: you already have an active call.</li>}
              {!validIndian && number && <li>Enter a valid 10-digit Indian mobile number.</li>}
            </ul>
          </div>
        </Panel>

        <Panel
          title="Call status"
          description="Status comes from Exotel callbacks and the Call Details API."
        >
          <div className="space-y-3 px-5 py-4 text-sm">
            {currentCall ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={TERMINAL.includes(currentCall.status) ? "outline" : "info"}>
                    {currentCall.statusLabel}
                  </Badge>
                  {currentCall.leadName ? <span>{currentCall.leadName}</span> : null}
                </div>
                <dl className="grid grid-cols-[100px_1fr] gap-y-1 text-muted-foreground">
                  <dt>Started</dt>
                  <dd className="text-foreground">{formatTime(currentCall.startedAt ?? currentCall.createdAt)}</dd>
                  <dt>Duration</dt>
                  <dd className="text-foreground">{formatDuration(currentCall.durationSeconds)}</dd>
                  {currentCall.failureReason ? (
                    <>
                      <dt>Failure</dt>
                      <dd className="text-destructive">{currentCall.failureReason}</dd>
                    </>
                  ) : null}
                </dl>
                {!TERMINAL.includes(currentCall.status) ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => void refreshStatus()}>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Refresh status
                  </Button>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Exotel Voice v1 has no documented hang-up API. End the call on your
                  phone handset; the final status arrives by callback.
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">No active call. Placed calls appear here with their real provider status.</p>
            )}

            {dispCall && TERMINAL.includes(dispCall.status) ? (
              <div className="space-y-2 border-t border-border/80 pt-4">
                <p className="font-medium">Record outcome for {dispCall.leadName ?? "this call"}</p>
                {dispCall.disposition ? (
                  <p className="text-muted-foreground">
                    Saved: {dispCall.dispositionLabel}
                    {dispCall.dispositionAt ? ` · ${formatTime(dispCall.dispositionAt)}` : ""}
                  </p>
                ) : null}
                <label className="block text-xs font-medium text-muted-foreground" htmlFor="disp-select">
                  Disposition
                </label>
                <select
                  id="disp-select"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={disposition}
                  onChange={(e) => setDisposition(e.target.value)}
                >
                  {DISPOSITIONS.map((d) => (
                    <option key={d} value={d}>
                      {d.replace(/_/g, " ").toLowerCase()}
                    </option>
                  ))}
                </select>
                <label className="block text-xs font-medium text-muted-foreground" htmlFor="disp-notes">
                  Notes
                </label>
                <textarea
                  id="disp-notes"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  rows={3}
                  value={dispNotes}
                  onChange={(e) => setDispNotes(e.target.value)}
                  placeholder="What happened on the call?"
                />
                {disposition === "CALLBACK_REQUESTED" ? (
                  <>
                    <label className="block text-xs font-medium text-muted-foreground" htmlFor="cb-at">
                      Callback date and time
                    </label>
                    <Input
                      id="cb-at"
                      type="datetime-local"
                      value={callbackAt}
                      onChange={(e) => setCallbackAt(e.target.value)}
                    />
                  </>
                ) : null}
                <Button type="button" className="w-full" disabled={savingDisp} onClick={() => void saveDisposition()}>
                  {savingDisp ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Save disposition
                </Button>
                <p className="text-xs text-muted-foreground">
                  Saving a disposition does not change the lead CRM status automatically.
                </p>
              </div>
            ) : null}
          </div>
        </Panel>
      </div>
    </div>
  );
}
