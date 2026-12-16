# Editable telephony settings

Operator guide for `/settings/telephony` (Stage 11).

## Access

| Role | Access |
| --- | --- |
| SUPER_ADMIN | Full: credentials, calling, recording, storage, connection tests, activation. |
| ADMIN | Operational calling settings, health view, Exotel test. No credential or recording/storage editing. |
| MANAGER | No access (the existing permission set does not grant `telephony.view`). |
| AGENT | No access. |

Permissions are enforced on every API call, not only in the UI:
`telephony.view`, `telephony.manage`, `telephony.credentials`,
`telephony.recording`. Credentials and recording are SUPER_ADMIN only.

## Configuration precedence

1. **Environment variable**, when set and not empty. The field is read-only in
   the UI and shows `Managed by <VARIABLE>`.
2. **Database value**, saved from the settings page.
3. **Field default** (for example calling window unset, retention 90 days).

A database value can never override a deployment safety flag. For example,
setting `EXOTEL_RECORDING_ENABLED=false` in the environment keeps recording
locked off even if a database row says `true`.

## Secret storage

- Secrets are encrypted with AES-256-GCM before storage.
- The key comes from `SETTINGS_ENCRYPTION_KEY` (32 bytes, base64, or 64 hex
  characters). Generate it with `openssl rand -base64 32`.
- The key is never stored in PostgreSQL. Keep it stable: changing it makes
  stored secrets unreadable and they must be entered again.
- No API response, page prop, log line or audit row contains a secret value.
  The UI only reports "Saved — hidden" or "Not set".
- Updating a secret requires a new value. Saved secrets are never read back.
- Losing the key is recoverable only by re-entering every secret.

## Calling activation

Enabling manual or progressive calling requires:

- Exotel credentials, caller ID, agent from number and webhook URL;
- both calling window hours set (0-23, Asia/Kolkata);
- a successful Exotel connection test;
- for progressive: manual calling enabled and
  `EXOTEL_ACCOUNT_CALL_VERIFIED=true`.

Missing or invalid calling hours block live calling. Every existing gate still
runs on each call: DND, lead scope, presence requirement, telephony readiness
(when enabled), campaign enrollment, calling window, one active call per agent,
and the workspace concurrent-call cap.

Enabling needs a typed confirmation phrase in the dialog.

## Recording storage providers

SUPER_ADMIN selects the active provider on the Recording tab and fills only
that provider's fields. Options: AWS S3, Cloudflare R2, Backblaze B2 and
Wasabi. Each provider stores credentials encrypted; saved secrets show
"Saved — hidden" and require a new value to change. Environment-managed
fields stay read-only.

- **AWS S3:** region, bucket, Access Key ID, Secret Access Key, optional
  endpoint, force path style.
- **Cloudflare R2:** account ID, bucket, Access Key ID, Secret Access Key,
  endpoint (defaults to the account endpoint), region fixed to `auto`.
- **Backblaze B2:** region, bucket, Application Key ID, Application Key,
  optional S3-compatible endpoint.
- **Wasabi:** documented region, bucket, Access Key ID, Secret Access Key,
  optional endpoint. Region and endpoint combination is validated.

The Recording tab shows the active provider, storage configuration status,
last successful test and the last test result reason. Changing the provider
or any storage field clears the saved verification and real-recording
attestation. Existing recordings keep their stored provider: old-provider
credentials must stay configured while those recordings remain.
Free-text secret inputs are never populated with saved values.

## Recording activation

Recording stays disabled until all of these are true:

1. Exotel account credentials are complete.
2. An administrator confirmed Exotel records calls on this account.
3. Private S3-compatible storage (S3, R2, B2 or Wasabi) is fully configured.
4. A storage probe (write, read, delete) succeeded.
5. Organizational compliance approval is recorded.
6. One real recorded call was verified end to end.

Changing any storage field voids the storage verification and the real-recording
attestation. Mock tests never satisfy prerequisites. Retention days is a
configuration value, not an approved legal policy. Legal hold is not implemented.

## Connection tests

- **Exotel:** authenticated read of the calls list. It never places a call.
  A saved credential does not prove a connection.
- **Storage:** writes one small `_healthcheck/telephony-<provider>-...`
  object, verifies it with HEAD, generates a 60-second signed URL and
  verifies it server-side, deletes it and confirms deletion with HEAD. It
  uses the saved configuration only. The result reports provider, connection,
  bucket accessibility, upload, HEAD, delete, signed URL and a safe failure
  reason. Changing storage settings voids the previous result.
- Tests are rate limited to 10 per minute per user and IP.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/settings/telephony` | Masked configuration view. |
| PATCH | `/api/settings/telephony` | Update permitted fields. |
| GET | `/api/settings/telephony/health` | Integration health. |
| POST | `/api/settings/telephony/test-exotel` | Exotel connection test. |
| POST | `/api/settings/telephony/test-storage` | Private storage probe. |
| POST | `/api/settings/telephony/recording` | Enable/disable recording. |
| POST | `/api/settings/telephony/calling` | Enable/disable manual or progressive calling. |

All routes require a session, return `Cache-Control: no-store`, validate input
with Zod, and audit changes without values.

## Known limitations

- Worker status reads `Unknown`: the worker stores no heartbeat.
- The timezone is fixed to Asia/Kolkata.
- Secret rotation requires re-entering the value; there is no re-encrypt tool.
- A multi-replica deployment shares the same database, so settings apply to
  every replica after the 10-second cache windows expire.
