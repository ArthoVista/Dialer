# Call Recording — Setup, Operation and Limitations

Status: **implemented and locally tested with mocked providers only.** No real
Exotel recording exists on this account. Do not describe the feature as
production-ready until the verification steps at the end succeed.

## What is implemented

- Recording is requested on manual and progressive outbound calls only when
  `EXOTEL_RECORDING_ENABLED=true` **and** private storage is configured.
  Progressive calls reuse the same initiation path, so both flows behave the
  same. Test calls keep their existing behaviour.
- Recording rows use the existing `CallRecording` model with an extended
  status enum: `NOT_AVAILABLE`, `PENDING`, `PROCESSING`, `AVAILABLE`,
  `FAILED`, `DELETED` (legacy `EXPIRED` is kept for old rows).
- Exotel sends `RecordingUrl` in the documented StatusCallback and Call
  Details response. The callback URL is temporary: the app stores only the
  file-name reference. The maintenance worker then reads the documented Call
  Details API, validates the URL host, downloads the audio once, and uploads
  it to private storage. A row becomes `AVAILABLE` only after that upload.
- Playback and download endpoints check the signed-in user's role and call
  scope, verify the stored object exists, then return a short-lived signed
  URL. Every grant writes an audit event.
- The maintenance worker also deletes expired recordings from storage and
  marks them `DELETED`. A failed delete keeps the row `AVAILABLE` so the next
  sweep retries.

## Exotel requirements (documented, not account-verified here)

- `Record=true` on Voice v1 Connect Two Numbers, with an ExoPhone caller ID.
- Account permission for recording.
- StatusCallback delivered over public HTTPS to
  `/api/telephony/webhooks/exotel` (form-encoded fields are accepted).
- Recording URL arrives in `RecordingUrl`. There is **no documented separate
  recording webhook and no callback signature**. Exotel's published controls
  are HTTPS, source-IP checks, payload validation and idempotency. This app
  adds an optional shared secret (`EXOTEL_WEBHOOK_SECRET`). Because Exotel
  cannot send custom headers, the calling side adds it to the StatusCallback
  URL as `?token=` automatically (the webhook also accepts the
  `x-exotel-webhook-secret` header for manual tests). Strict payload
  validation, idempotency, and a URL host allowlist also apply. None of this
  is cryptographic provider verification; treat it as defence in depth.
- Exotel does not document when the URL becomes valid. The worker retries up
  to 5 times with backoff, so delayed availability is expected.

## Storage

Use a private bucket. The app requests `PUT`, `HEAD`, `DELETE` and a
query-signed `GET` (AWS Signature Version 4) against an S3-compatible
endpoint.

- Bucket policy: no public read. Only the server credentials may read/write.
- No CORS rule is needed; the browser never calls the bucket directly.
- Recordings are never stored in PostgreSQL and never streamed through the
  app process in this implementation; the signed URL is short-lived
  (default 300 s) and is not persisted.

If `RECORDING_STORAGE_PROVIDER` or the S3 values are missing, the app reports
`NOT_CONFIGURED` and does not claim to store audio. Callback rows are kept as
`NOT_AVAILABLE` with a safe reason.

## Permissions

| Role | View | Play | Download | Delete / retention |
|---|---|---|---|---|
| Super Admin | yes | yes | yes | yes |
| Admin | yes | yes | yes | yes |
| Manager | team + own | team + own | team + own | no |
| Agent | own calls | own calls | no | no |

Scope is enforced in the database query through the existing call scope
helper. Hiding a button is never the control.

## Retention and legal hold

`RECORDING_RETENTION_DAYS` defaults to 90 days. Confirm the value with the
organization before production. Expired audio is deleted by the worker and
the row becomes `DELETED`; non-audio metadata is kept.

**Legal hold is not implemented.** The app cannot know that a hold exists.
For any matter under hold, disable retention or stop the worker and exclude
those calls operationally. Do not claim hold support.

## Compliance (not satisfied by code)

Call recording in India is compliance-sensitive. Before enabling:

- Get written approval from the organization and qualified compliance
  counsel.
- Confirm consent/notification requirements and whether Exotel supports the
  approved announcement flow. Implement it before recording real customers.
- Publish the recording policy; define who may access recordings, retention,
  and deletion.
- Keep DND and calling-window checks independent of recording. They remain
  in force regardless of this feature.
- Review audit logs for playback/download/delete.

Having this feature does **not** make the app TRAI-compliant.

## Enable safely

1. Confirm account recording permission and consent process with Exotel and
   compliance.
2. Create a private bucket and a least-privilege key.
3. Set the recording and storage variables (see `.env.example`).
4. Place one authorized real call to a consenting test number.
5. Confirm in the database that the callback created a `PENDING` row, the
   worker moved it to `AVAILABLE`, and the object exists in the bucket.
6. Play it once through `/call-history/[id]` and confirm the audit row.

## Disable immediately

Set `EXOTEL_RECORDING_ENABLED=false` and restart the app. New calls omit
`Record=true`. Pending rows become `NOT_AVAILABLE` at the next sweep. To stop
storage cleanup as well, stop the worker.

## Known limitations

- No real Exotel recording has been verified on this account.
- No standalone recording callback; only the documented StatusCallback.
- No provider signature to verify callbacks.
- No legal hold, no per-user recording ACL beyond the role/scope model.
- No delete UI; deletion is retention-driven. `recordings.delete` exists for
  future admin tooling.
- Browser audio playback was not automated in tests.

## Stage 11 — settings page integration

Recording, retention and private storage can now be configured on
`/settings/telephony` (SUPER_ADMIN). Precedence: a set environment variable
locks the field; otherwise the saved value applies. Secrets are encrypted with
`SETTINGS_ENCRYPTION_KEY` and are never returned.

Enabling recording from the UI is a separate confirmed action and is blocked
until: Exotel credentials are complete, Exotel recording is confirmed on the
account, storage is configured, a storage probe succeeded, compliance approval
is recorded, and a real recorded call was verified. Changing any storage field
clears the probe result and the real-recording attestation. Retention days is a
setting, not an approved policy. See `docs/TELEPHONY_SETTINGS.md`.
