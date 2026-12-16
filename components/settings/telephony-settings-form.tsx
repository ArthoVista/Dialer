"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, PlugZap, Save, ShieldCheck } from "lucide-react";

import { Panel } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type {
  ActivationBlockerView,
  SettingFieldView,
  TelephonySettingsView,
} from "@/lib/services/settings/telephony-settings-service";
import { cn } from "@/lib/utils";

type TabKey = "EXOTEL" | "CALLING" | "RECORDING" | "HEALTH";
type DraftValue = string | boolean | number | null;
type Notice = { tone: "ok" | "error" | "info"; text: string } | null;

const TABS: { key: TabKey; label: string }[] = [
  { key: "EXOTEL", label: "Exotel account" },
  { key: "CALLING", label: "Calling" },
  { key: "RECORDING", label: "Recording" },
  { key: "HEALTH", label: "Integration health" },
];

const PROVIDER_LABELS: Record<string, string> = {
  s3: "AWS S3",
  r2: "Cloudflare R2",
  backblaze: "Backblaze B2",
  wasabi: "Wasabi",
};

const PROVIDER_FIELD_KEYS: Record<string, string[]> = {
  s3: [
    "s3Region",
    "s3Bucket",
    "s3AccessKeyId",
    "s3SecretAccessKey",
    "s3Endpoint",
    "s3ForcePathStyle",
  ],
  r2: [
    "r2AccountId",
    "r2Bucket",
    "r2AccessKeyId",
    "r2SecretAccessKey",
    "r2Endpoint",
  ],
  backblaze: [
    "b2Region",
    "b2Bucket",
    "b2KeyId",
    "b2ApplicationKey",
    "b2Endpoint",
  ],
  wasabi: [
    "wasabiRegion",
    "wasabiBucket",
    "wasabiAccessKeyId",
    "wasabiSecretAccessKey",
    "wasabiEndpoint",
  ],
};

const RECORDING_PHRASE = "ENABLE RECORDING";
const CALLING_PHRASES = {
  MANUAL: "ENABLE MANUAL CALLING",
  PROGRESSIVE: "ENABLE PROGRESSIVE CALLING",
} as const;

function formatDate(value: string | null): string {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
}

function yesNoUnknown(value: boolean | null): string {
  if (value === null) return "Unknown";
  return value ? "Yes" : "No";
}

function noticeClass(tone: "ok" | "error" | "info"): string {
  if (tone === "ok") {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
  if (tone === "error") {
    return "border-destructive/30 bg-destructive/10 text-destructive";
  }
  return "border-border bg-secondary text-muted-foreground";
}

function fieldDraftValue(field: SettingFieldView): DraftValue {
  if (field.secret) return "";
  return field.value ?? "";
}

function draftFromFields(fields: SettingFieldView[]): Record<string, DraftValue> {
  const draft: Record<string, DraftValue> = {};
  for (const field of fields) draft[field.key] = fieldDraftValue(field);
  return draft;
}

function valueEquals(a: DraftValue, b: DraftValue): boolean {
  if (a === null || a === "") return b === null || b === "";
  if (b === null || b === "") return false;
  return String(a) === String(b);
}

function BlockerList({ blockers }: { blockers: ActivationBlockerView[] }) {
  if (blockers.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
        <Check aria-hidden="true" className="size-4" />
        All configured prerequisites currently pass.
      </p>
    );
  }
  return (
    <ul className="space-y-1.5 text-sm text-muted-foreground">
      {blockers.map((blocker) => (
        <li key={blocker.code} className="flex gap-2">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <span>{blocker.message}</span>
        </li>
      ))}
    </ul>
  );
}

function FieldRow({
  field,
  draft,
  disabled,
  onChange,
}: {
  field: SettingFieldView;
  draft: DraftValue;
  disabled: boolean;
  onChange: (value: DraftValue) => void;
}) {
  const readOnly = !field.editable || disabled;
  const isBoolean = field.type === "boolean";

  return (
    <div className="grid gap-1.5 border-b border-border/60 px-5 py-3 last:border-b-0 sm:grid-cols-[220px_1fr] sm:items-start sm:gap-4">
      <div className="space-y-0.5">
        <label htmlFor={`setting-${field.key}`} className="text-sm font-medium">
          {field.label}
        </label>
        <p className="text-xs leading-5 text-muted-foreground">{field.description}</p>
        <div className="flex flex-wrap gap-1 pt-1">
          {field.envLocked ? (
            <Badge variant="outline" className="text-[10px]">
              Managed by {field.envName}
            </Badge>
          ) : null}
          {field.secret && field.hasValue ? (
            <Badge variant="success" className="text-[10px]">
              Saved — hidden
            </Badge>
          ) : null}
          {field.secret && !field.hasValue ? (
            <Badge variant="outline" className="text-[10px]">
              Not set
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="sm:pt-0.5">
        {isBoolean ? (
          <label className="flex min-h-9 items-center gap-2.5 text-sm">
            <input
              id={`setting-${field.key}`}
              type="checkbox"
              className="size-4 rounded border-input accent-accent"
              checked={draft === true}
              disabled={readOnly}
              onChange={(event) => onChange(event.target.checked)}
            />
            <span>{draft === true ? "On" : "Off"}</span>
          </label>
        ) : field.type === "enum" ? (
          <select
            id={`setting-${field.key}`}
            className="flex h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-60"
            value={typeof draft === "string" ? draft : ""}
            disabled={readOnly}
            onChange={(event) => onChange(event.target.value)}
          >
            {(field.options ?? []).map((option) => (
              <option key={option || "empty"} value={option}>
                {option ? (PROVIDER_LABELS[option] ?? option) : "Not configured"}
              </option>
            ))}
          </select>
        ) : (
          <Input
            id={`setting-${field.key}`}
            type={field.secret ? "password" : field.type === "int" ? "number" : "text"}
            autoComplete="off"
            inputMode={field.type === "int" ? "numeric" : undefined}
            value={typeof draft === "number" ? String(draft) : (draft as string | null) ?? ""}
            placeholder={
              field.secret && field.hasValue
                ? "Saved (hidden). Enter a new value to replace it."
                : field.secret
                  ? "Enter a value"
                  : undefined
            }
            disabled={readOnly}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>
    </div>
  );
}

export function TelephonySettingsClient({
  initialView,
}: {
  initialView: TelephonySettingsView;
}) {
  const [view, setView] = useState(initialView);
  const [tab, setTab] = useState<TabKey>("EXOTEL");
  const [draft, setDraft] = useState(() => draftFromFields(initialView.fields));
  const [savedDraft, setSavedDraft] = useState(() =>
    draftFromFields(initialView.fields),
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<"exotel" | "storage" | null>(null);
  const [activating, setActivating] = useState(false);
  const [dialog, setDialog] = useState<
    | { kind: "recording"; enabled: boolean }
    | { kind: "call"; mode: "MANUAL" | "PROGRESSIVE"; enabled: boolean }
    | null
  >(null);
  const [phrase, setPhrase] = useState("");

  const dirtyKeys = useMemo(() => {
    const keys: string[] = [];
    for (const field of view.fields) {
      if (!field.editable) continue;
      const current = draft[field.key] ?? "";
      if (field.secret) {
        if (typeof current === "string" && current.trim().length > 0) {
          keys.push(field.key);
        }
        continue;
      }
      if (!valueEquals(current, savedDraft[field.key] ?? "")) keys.push(field.key);
    }
    return keys;
  }, [draft, savedDraft, view.fields]);

  const dirty = dirtyKeys.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function applyView(next: TelephonySettingsView) {
    setView(next);
    const reset = draftFromFields(next.fields);
    setDraft(reset);
    setSavedDraft(reset);
  }

  async function refreshView() {
    const response = await fetch("/api/settings/telephony", {
      cache: "no-store",
    });
    if (!response.ok) return;
    const next = (await response.json()) as TelephonySettingsView;
    applyView(next);
  }

  async function save() {
    if (!dirty) return;
    setSaving(true);
    setNotice(null);
    try {
      const values: Record<string, unknown> = {};
      for (const key of dirtyKeys) values[key] = draft[key];
      const response = await fetch("/api/settings/telephony", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        view?: TelephonySettingsView;
      };
      if (!response.ok) {
        setNotice({
          tone: "error",
          text: body.error ?? "The configuration could not be saved.",
        });
        return;
      }
      if (body.view) applyView(body.view);
      setNotice({
        tone: "ok",
        text: "Configuration saved. Connection status is unchanged until a test passes.",
      });
    } catch {
      setNotice({ tone: "error", text: "The configuration could not be saved." });
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    const reset = draftFromFields(view.fields);
    setDraft(reset);
    setNotice(null);
  }

  async function runTest(kind: "exotel" | "storage") {
    setTesting(kind);
    setNotice(null);
    try {
      const response = await fetch(
        kind === "exotel"
          ? "/api/settings/telephony/test-exotel"
          : "/api/settings/telephony/test-storage",
        { method: "POST" },
      );
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      setNotice({
        tone: body.ok ? "ok" : "error",
        text: body.message ?? body.error ?? "The connection test did not finish.",
      });
      await refreshView();
    } catch {
      setNotice({ tone: "error", text: "The connection test could not run." });
    } finally {
      setTesting(null);
    }
  }

  async function submitActivation(
    target:
      | { kind: "recording"; enabled: boolean }
      | { kind: "call"; mode: "MANUAL" | "PROGRESSIVE"; enabled: boolean },
    confirmation: string,
  ) {
    setActivating(true);
    setNotice(null);
    try {
      const response = await fetch(
        target.kind === "recording"
          ? "/api/settings/telephony/recording"
          : "/api/settings/telephony/calling",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            target.kind === "recording"
              ? { enabled: target.enabled, confirmation }
              : { mode: target.mode, enabled: target.enabled, confirmation },
          ),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        view?: TelephonySettingsView;
      };
      if (!response.ok) {
        setNotice({
          tone: "error",
          text: body.error ?? "The change could not be applied.",
        });
        return;
      }
      if (body.view) applyView(body.view);
      setDialog(null);
      setPhrase("");
      setNotice({
        tone: "ok",
        text: target.enabled
          ? "Activated. Server-side safety gates are still enforced on every call."
          : "Deactivated. No new calls will use this setting.",
      });
    } catch {
      setNotice({ tone: "error", text: "The change could not be applied." });
    } finally {
      setActivating(false);
    }
  }

  const fieldsByGroup = (group: "EXOTEL" | "CALLING" | "RECORDING" | "STORAGE") =>
    view.fields.filter((field) => field.group === group);

  const storageFields = fieldsByGroup("STORAGE");
  const providerField = storageFields.find(
    (field) => field.key === "storageProvider",
  );
  const activeProviderDraft =
    typeof draft.storageProvider === "string" ? draft.storageProvider : "";
  const providerFieldKeys = PROVIDER_FIELD_KEYS[activeProviderDraft] ?? [];
  const providerFields = storageFields.filter((field) =>
    providerFieldKeys.includes(field.key),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2 shadow-panel">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={cn(
              "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              tab === item.key
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
            aria-current={tab === item.key ? "page" : undefined}
          >
            {item.label}
          </button>
        ))}
        <div className="ml-auto flex flex-wrap items-center gap-2 pr-1">
          {dirty ? (
            <>
              <span className="text-xs text-amber-700 dark:text-amber-300">
                Unsaved changes
              </span>
              <Button variant="ghost" size="sm" onClick={cancel} disabled={saving}>
                Cancel
              </Button>
              <Button size="sm" onClick={save} disabled={saving}>
                {saving ? (
                  <Loader2 aria-hidden="true" className="mr-2 size-4 animate-spin" />
                ) : (
                  <Save aria-hidden="true" className="mr-2 size-4" />
                )}
                Save configuration
              </Button>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">No unsaved changes</span>
          )}
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          className={cn(
            "rounded-lg border px-4 py-3 text-sm",
            noticeClass(notice.tone),
          )}
        >
          {notice.text}
        </div>
      ) : null}

      {tab === "EXOTEL" ? (
        <>
          <Panel
            title="Exotel account"
            description="Credentials are encrypted at rest and never returned to the browser. Environment-managed fields are read-only."
          >
            {fieldsByGroup("EXOTEL").map((field) => (
              <FieldRow
                key={field.key}
                field={field}
                draft={draft[field.key] ?? ""}
                disabled={saving}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, [field.key]: value }))
                }
              />
            ))}
          </Panel>

          <Panel
            title="Connection test"
            description="An authenticated read against Exotel. It never places a call, and a saved key does not prove a connection."
          >
            <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-muted-foreground">
                <p>
                  Last test: {formatDate(view.exotel.lastHealthCheckAt)} —{" "}
                  <strong>{yesNoUnknown(view.exotel.lastHealthCheckOk)}</strong>
                </p>
                {view.exotel.lastHealthCheckNote ? (
                  <p className="mt-1 text-xs">{view.exotel.lastHealthCheckNote}</p>
                ) : null}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => runTest("exotel")}
                disabled={testing !== null || saving}
              >
                {testing === "exotel" ? (
                  <Loader2 aria-hidden="true" className="mr-2 size-4 animate-spin" />
                ) : (
                  <PlugZap aria-hidden="true" className="mr-2 size-4" />
                )}
                Test Exotel connection
              </Button>
            </div>
          </Panel>
        </>
      ) : null}

      {tab === "CALLING" ? (
        <>
          <Panel
            title="Calling controls"
            description="Enabling calling requires every prerequisite. DND, lead scope, presence, campaign enrollment and calling-window checks still run on every call."
          >
            <div className="divide-y">
              <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium">Manual calling</p>
                  <p className="text-xs text-muted-foreground">
                    Agents place click-to-call calls from the dialer.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={view.calling.manualEnabled ? "warning" : "outline"}>
                    {view.calling.manualEnabled ? "Enabled" : "Off"}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDialog({
                        kind: "call",
                        mode: "MANUAL",
                        enabled: !view.calling.manualEnabled,
                      })
                    }
                  >
                    {view.calling.manualEnabled ? "Disable" : "Enable"}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium">Progressive calling</p>
                  <p className="text-xs text-muted-foreground">
                    Automatic dialing in preview mode until every gate passes.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={view.calling.progressiveEnabled ? "warning" : "outline"}
                  >
                    {view.calling.progressiveEnabled ? "Enabled" : "Off"}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDialog({
                        kind: "call",
                        mode: "PROGRESSIVE",
                        enabled: !view.calling.progressiveEnabled,
                      })
                    }
                  >
                    {view.calling.progressiveEnabled ? "Disable" : "Enable"}
                  </Button>
                </div>
              </div>
            </div>
          </Panel>

          <Panel
            title="Calling window and limits"
            description="Times use Asia/Kolkata. Missing or invalid calling hours block live calling."
          >
            {fieldsByGroup("CALLING").map((field) => (
              <FieldRow
                key={field.key}
                field={field}
                draft={draft[field.key] ?? ""}
                disabled={saving}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, [field.key]: value }))
                }
              />
            ))}
            <div className="flex items-start justify-between gap-4 px-5 py-3">
              <div>
                <p className="text-sm font-medium">Timezone</p>
                <p className="text-xs text-muted-foreground">
                  Fixed for this deployment.
                </p>
              </div>
              <span className="text-sm font-medium">Asia/Kolkata (IST)</span>
            </div>
          </Panel>

          <Panel title="Activation requirements" description="Live gate status.">
            <div className="space-y-3 px-5 py-4">
              <BlockerList blockers={view.calling.enableBlockers} />
              {!view.calling.withinCallingWindow ? (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  The current time is outside the calling window. Calls stay blocked
                  until the window reopens.
                </p>
              ) : null}
            </div>
          </Panel>
        </>
      ) : null}

      {tab === "RECORDING" ? (
        <>
          <Panel
            title="Recording readiness"
            description="Recording stays off until every prerequisite passes. Mock tests never satisfy verification."
          >
            <div className="space-y-3 px-5 py-4">
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <p>
                  Feature:{" "}
                  <Badge variant={view.recording.ready ? "success" : "outline"}>
                    {view.recording.enabled ? "Enabled" : "Off"}
                  </Badge>
                </p>
                <p>
                  Active provider:{" "}
                  <strong>
                    {view.recording.storageProviderLabel ?? "Not selected"}
                  </strong>
                </p>
                <p>
                  Storage:{" "}
                  <Badge
                    variant={view.recording.storageConfigured ? "success" : "warning"}
                  >
                    {view.recording.storageConfigured ? "Configured" : "Not configured"}
                  </Badge>
                </p>
                <p>
                  Storage verified:{" "}
                  <strong>{formatDate(view.recording.storageVerifiedAt)}</strong>
                </p>
                <p>
                  Last storage test:{" "}
                  <strong>{formatDate(view.recording.storageLastTestAt)}</strong> —{" "}
                  <strong>{yesNoUnknown(view.recording.storageLastTestOk)}</strong>
                </p>
                <p>
                  Encryption key:{" "}
                  <strong>
                    {view.recording.encryptionConfigured ? "Configured" : "Missing"}
                  </strong>
                </p>
              </div>
              {view.recording.storageLastTestMessage ? (
                <p className="text-xs text-muted-foreground">
                  Last test reason: {view.recording.storageLastTestMessage}
                </p>
              ) : null}
              <BlockerList blockers={view.recording.enableBlockers} />
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => runTest("storage")}
                  disabled={testing !== null || saving}
                >
                  {testing === "storage" ? (
                    <Loader2 aria-hidden="true" className="mr-2 size-4 animate-spin" />
                  ) : (
                    <ShieldCheck aria-hidden="true" className="mr-2 size-4" />
                  )}
                  Test storage connection
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={view.recording.enabled ? "outline" : "default"}
                  onClick={() =>
                    setDialog({ kind: "recording", enabled: !view.recording.enabled })
                  }
                >
                  {view.recording.enabled ? "Disable recording" : "Enable recording"}
                </Button>
              </div>
            </div>
          </Panel>

          <Panel
            title="Recording settings"
            description="Retention is a configuration value, not an approved legal policy."
          >
            {fieldsByGroup("RECORDING").map((field) => (
              <FieldRow
                key={field.key}
                field={field}
                draft={draft[field.key] ?? ""}
                disabled={saving}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, [field.key]: value }))
                }
              />
            ))}
          </Panel>

          <Panel
            title="Private storage"
            description="The bucket must be private. Changing the provider or any storage field voids the saved verification and real-recording attestation. Existing recordings stay on the provider they were stored with."
          >
            {providerField ? (
              <FieldRow
                field={providerField}
                draft={draft[providerField.key] ?? ""}
                disabled={saving}
                onChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    [providerField.key]: value,
                  }))
                }
              />
            ) : null}
            {activeProviderDraft ? (
              providerFields.map((field) => (
                <FieldRow
                  key={field.key}
                  field={field}
                  draft={draft[field.key] ?? ""}
                  disabled={saving}
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, [field.key]: value }))
                  }
                />
              ))
            ) : (
              <p className="px-5 py-4 text-sm text-muted-foreground">
                Select a storage provider to show its configuration fields.
              </p>
            )}
            {activeProviderDraft === "r2" ? (
              <p className="border-t border-border/60 px-5 py-3 text-xs text-muted-foreground">
                Region is fixed to <code>auto</code> for Cloudflare R2.
              </p>
            ) : null}
          </Panel>
        </>
      ) : null}

      {tab === "HEALTH" ? (
        <>
          <Panel
            title="Exotel"
            description="Unperformed checks show Unknown. Nothing here is fabricated."
          >
            <div className="divide-y">
              <HealthRow label="Credentials">
                {view.health.exotel.configured
                  ? "Configured"
                  : `Missing: ${view.health.exotel.missingVariables.join(", ") || "unknown"}`}
              </HealthRow>
              <HealthRow label="Connection status">
                {view.health.exotel.connectionStatus.replaceAll("_", " ")}
              </HealthRow>
              <HealthRow label="Last connection test">
                {formatDate(view.health.exotel.lastHealthCheckAt)} —{" "}
                {yesNoUnknown(view.health.exotel.lastHealthCheckOk)}
              </HealthRow>
              <HealthRow label="Webhook URL">
                {view.health.exotel.webhookUrlConfigured ? "Configured" : "Not set"}
              </HealthRow>
              <HealthRow label="Webhook secret">
                {view.health.exotel.webhookSecretConfigured ? "Configured" : "Not set"}
              </HealthRow>
              <HealthRow label="Last webhook received">
                {formatDate(view.health.exotel.lastWebhookReceivedAt)}
              </HealthRow>
              <HealthRow label="Webhooks (24h)">
                {view.health.exotel.webhookEvents24h} received ·{" "}
                {view.health.exotel.failedWebhooks24h} failed
              </HealthRow>
            </div>
          </Panel>

          <Panel title="Recording storage and ingestion">
            <div className="divide-y">
              <HealthRow label="Active provider">
                {view.health.recording.storageProviderLabel ?? "Not selected"}
              </HealthRow>
              <HealthRow label="Storage readiness">
                {view.health.recording.storageConfigured
                  ? "Configured"
                  : "Not configured"}
              </HealthRow>
              <HealthRow label="Storage verified">
                {formatDate(view.health.recording.storageVerifiedAt)}
              </HealthRow>
              <HealthRow label="Last storage test">
                {formatDate(view.health.recording.storageLastTestAt)} —{" "}
                {yesNoUnknown(view.health.recording.storageLastTestOk)}
                {view.health.recording.storageLastTestMessage
                  ? ` — ${view.health.recording.storageLastTestMessage}`
                  : ""}
              </HealthRow>
              <HealthRow label="Last successful ingestion">
                {formatDate(view.health.recording.lastSuccessfulIngestionAt)}
              </HealthRow>
              <HealthRow label="Last failed ingestion">
                {formatDate(view.health.recording.lastFailedIngestionAt)}
              </HealthRow>
              <HealthRow label="Worker status">
                {view.health.worker.status} — {view.health.worker.note}
              </HealthRow>
            </div>
          </Panel>
        </>
      ) : null}

      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDialog(null);
            setPhrase("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog?.enabled ? "Confirm activation" : "Confirm deactivation"}
            </DialogTitle>
            <DialogDescription>
              {dialog?.kind === "recording"
                ? "Recording stays disabled until Exotel recording, private storage, compliance approval and a real verified recording all exist."
                : "Calling stays blocked by DND, lead scope, presence, campaign enrollment, calling hours and provider gates."}
            </DialogDescription>
          </DialogHeader>

          {dialog?.enabled ? (
            <div className="space-y-2">
              {dialog.kind === "call" ? (
                <BlockerList blockers={view.calling.enableBlockers} />
              ) : (
                <BlockerList blockers={view.recording.enableBlockers} />
              )}
              <label htmlFor="activation-phrase" className="block pt-2 text-xs font-medium">
                Type{" "}
                <code>
                  {dialog.kind === "recording"
                    ? RECORDING_PHRASE
                    : CALLING_PHRASES[dialog.mode]}
                </code>{" "}
                to confirm
              </label>
              <Input
                id="activation-phrase"
                value={phrase}
                autoComplete="off"
                onChange={(event) => setPhrase(event.target.value)}
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              New calls will not use this setting. Existing data is unchanged.
            </p>
          )}

          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setDialog(null);
                setPhrase("");
              }}
              disabled={activating}
            >
              Cancel
            </Button>
            <Button
              variant={dialog?.enabled ? "default" : "outline"}
              disabled={
                activating ||
                (dialog?.enabled === true &&
                  phrase.trim() !==
                    (dialog.kind === "recording"
                      ? RECORDING_PHRASE
                      : CALLING_PHRASES[dialog.mode]))
              }
              onClick={() => {
                if (!dialog) return;
                void submitActivation(dialog, phrase.trim());
              }}
            >
              {activating ? (
                <Loader2 aria-hidden="true" className="mr-2 size-4 animate-spin" />
              ) : null}
              {dialog?.enabled ? "Activate" : "Deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="text-xs text-muted-foreground">
        Saving configuration never proves a provider connection. Run the
        connection tests, then verify one real call before go-live.
      </p>
    </div>
  );
}

function HealthRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium sm:text-right">{children}</span>
    </div>
  );
}
