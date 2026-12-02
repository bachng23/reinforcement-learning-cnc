# SC-MatchPPO API integration

Base: `frontend-redesign@f8ebf7cbbd78d31b944b168b4a37174893f68489`, PR75.
Branch: `backend/sc-matchppo-integration`; target: `frontend-redesign`.
Backend owns the public contract, owner scope, durable history, command decisions,
revision arbitration and receipts. Private runtime source/checkpoints stay outside
the AIMS checkout. This contract is the backend M0 handoff for partner review.

## Public contract

Namespace `/api/v1/research/sc-matchppo`. Existing research cookie/Bearer auth and
success/error envelopes, request correlation ID and no-store responses apply.
Active ADMIN/ENGINEER write; any active user reads owned sessions; ADMIN reads all.
No role/actor/time from the browser. Direct IDs, events, history, Compare and
What-if all check scope before receipt replay. Missing/inaccessible IDs return
404 SC_MATCHPPO_SESSION_NOT_FOUND. Unknown/repeated query/body fields are rejected.

`GET capabilities` returns availability, both presets, pinned/current release,
policies, 96 hours and stepSeconds=3600. Unconfigured/unavailable capabilities can
return 200 available=false with a safe reason code; writes fail with 503.
`POST sessions` accepts preset, optional uint32 seed (default 991234321), reviewMode
MANUAL (default) or AUTO and Idempotency-Key. Each successful create produces a
new AIMS UUID even when the runtime returns the same content-addressed reference.
`GET sessions/:id` returns the persisted revision without contacting/inferencing
the runtime. It remains readable when the pinned runtime is temporarily offline.

`POST commands` requires expectedRevision and a key. MANUAL advance opens REVIEW
at the same hour, revision+1, including WAIT proposals. AUTO advance commits the
recommendation and moves exactly one hour. approve/override require the current
public proposalId and a reason. Override accepts technicianId/machineId pairs,
including [] for WAIT; runtime determines kind and duration. Invalid/stale writes
do not change hour, revision, pending proposal, history, audit or receipt.

Public machines use M1..M24, lines L1..L4 and technicians T1..T3. Machine positions
are 1..6. Runtime IDs for jobs/events/incidents are encoded with the AIMS session
identity. Proposal IDs are session-scoped opaque tokens, not runtime refs.
`snapshotRef`, service origin/token and raw internal errors never reach browsers.
Sensors distinguish AVAILABLE / NOT_INSTRUMENTED / DROPOUT; missing readings
remain null. stable-50 has 12 sensors; dropout-50 has 12 until hour 48, then 4.
KPI availability is a fraction 0..1 over observation.metrics.hours. Costs use
SIMULATION_COST_UNITS, with PM/CM/weighted machine downtime/line shutdown/setup
kept separate. No fabricated health, forecasts or zero-filled sensor gaps.

## History, cursors and consistency

Events sort sequence ASC. Sequence is a session-local immutable append order,
including original runtime order within an hour. Filter machineId/type; limit
1..100 (default 50). Machine history sorts hour ASC, limit 1..97 (default 24),
includes hour 0 and one observation per committed physical hour. Each sample has
the public machine observation plus event/job references for that hour.
Opaque HMAC cursors bind actor/role/session/filter/sort and a first-page watermark.
Later commits cannot move the upper bound of an existing pagination walk; restart
without cursor to poll new history. Cursor tampering or scope mismatch is 400.
GETs use one repeatable-read DB transaction and never change session state.

Write lock order: actor row FOR SHARE → actor/key advisory lock → session row
FOR UPDATE. Preparation/runtime work happens outside DB transactions. Final write
rechecks DB active/global role, scope and revision before committing state,
physical-hour observation, event sequence, decision, audit and receipt atomically.
Two tabs with one revision have one winner. Receipts are immutable per actor/key
across this namespace and hash operation/target/body. Same body/key returns exact
original response even after a later command; changed body/target is 409.
Runtime may publish an unused immutable child after a losing DB race/rollback;
AIMS never advances to it, and retry uses the original immutable source reference.

## Compare / What-if

Both POST endpoints require expectedRevision and Idempotency-Key. Compare accepts
hours 1..96 (default 96) and uses client.compare from the scenario start at hour 0,
SC-MatchPPO versus Dynamic Priority with shared preset/seed/noise. What-if accepts
the current REVIEW proposal, alternate assignments and hours 1..16 (default 8).
It changes only the first decision at that snapshot; both continuations use
SC-MatchPPO. The actual end is min(sourceHour+hours,96).
Results have analysisId and provenance (source revision/hour, release, preset,
seed, requested/actual window, controllers). windowMetrics are authoritative for
the displayed window; observation.metrics may include the prefix. No Node scoring.
Trial job/event/incident IDs include analysis and lane scope. Analyses/receipts and
their own audit commit separately; source revision, observation history, events,
decision audit and updatedAt remain unchanged. Final revision fencing rejects a
preview computed from a session that changed during the request.

## Runtime, errors and rollout

Server-only SC_MATCHPPO_URL (HTTP(S) origin), SC_MATCHPPO_SERVICE_TOKEN and optional
SC_MATCHPPO_RELEASE_ID for admission pinning. Optional SC_MATCHPPO_TIMEOUT_MS is
1000..120000, default 15000. Use createSCMatchPPOClient from PR75; never accept
runtime URLs or release paths in browser input. Keep runtime SQLite and original
release deployment for existing refs. Cached GET can reopen the stored view, but
subsequent commands require that exact reference/release. RELEASE_MISMATCH or
missing stored snapshot becomes 503 SC_MATCHPPO_RELEASE_UNAVAILABLE, never rebase.
Stale/proposal conflicts: 409 with safe detailed code. Invalid matching: 422 with
numeric violations only. Missing service/auth/config/release: 503. Timeout: 504.
Malformed or inconsistent runtime output: 502. Internal paths/tokens are stripped.

Migration is additive; do not edit old migration files or rewrite canonical JSON.
Legacy JCST and Joint MBRL/Direct routes/deep links stay unchanged. Default-entry
switch is intentionally pending Flex's integrated acceptance, not a backend flag
enabled merely because fixture tests pass.

M2 requires owner-provided staging origin, secret and release/checkpoint. No such
configuration is present locally at task start. Fixture tests establish API/DB
safety, not checkpoint parity or physical-engine acceptance. Use the staging
smoke harness for create/REVIEW/approve/override, PM/CM completion, reload after
runtime restart and Compare/What-if. Record actual release and SHA before M3.

## Reproduce and cut over

* `npm ci && npm run prisma:generate`
* Dedicated test DB: set TEST_DATABASE_URL, then `npm run test:sc-matchppo`.
  Alternatively `node tests/helpers/run-sc-matchppo-local.js` starts/stops an
  isolated PostgreSQL18 loopback cluster and drops only its owned schemas.
* Contract: `node scripts/export-sc-matchppo-contract.js --check` and
  `node scripts/export-sc-matchppo-examples.js --check`.
* Fresh deployment: `npx prisma migrate deploy`, then configure the server-only
  origin/token and optional release admission pin. No fixture fallback in service.
* Verify capabilities with an authenticated engineer, create a MANUAL session,
  advance to REVIEW, use its public proposalId to approve/override, then GET the
  same session and event/history URLs. Use OpenAPI examples to generate types.

Staging: export AIMS_API_URL as the Express origin and AIMS_ACCESS_TOKEN for a
test engineer account. Run `npm run sc-matchppo:smoke -- --preset dropout-50
--hours 96 --out artifacts/sc-dropout-staging.json`. Run stable-50 independently.
To exercise owner-managed restart, first use `--before-restart --out
artifacts/sc-restart-before.json`. Ask the owner to restart the runtime while
retaining its SQLite store and release, then run `--resume
artifacts/sc-restart-before.json --hours 96 --out artifacts/sc-restart-after.json`.
The harness never restarts services or exports credentials/snapshotRef. A missing
staging account/origin is a blocked check (exit 2), not a successful test.

Record receipt/race/rollback integration output, exact head SHA, actual release,
both preset reports, restart result and Flex parity/E2E before default admission.
The frontend entrypoint remains unchanged until that acceptance is explicit.

Authenticated API sequence (PowerShell; token comes from the existing login flow):

```powershell
$api = 'http://localhost:3001/api/v1/research/sc-matchppo'
$headers = @{ Authorization = "Bearer $env:AIMS_ACCESS_TOKEN"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$session = (Invoke-RestMethod "$api/sessions" -Method Post -Headers $headers -ContentType 'application/json' -Body '{"preset":"stable-50","reviewMode":"MANUAL"}').data
$headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
$body = @{command='advance';expectedRevision=$session.revision} | ConvertTo-Json
$review = (Invoke-RestMethod "$api/sessions/$($session.sessionId)/commands" -Method Post -Headers $headers -ContentType 'application/json' -Body $body).data
$headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
$body = @{command='approve';expectedRevision=$review.revision;proposalId=$review.pendingProposal.proposalId;reason='Reviewed assignment'} | ConvertTo-Json
Invoke-RestMethod "$api/sessions/$($session.sessionId)/commands" -Method Post -Headers $headers -ContentType 'application/json' -Body $body
Invoke-RestMethod "$api/sessions/$($session.sessionId)/events?limit=20" -Headers $headers
Invoke-RestMethod "$api/sessions/$($session.sessionId)/machines/M1/history?limit=24" -Headers $headers
```

Use the actual Express port for the deployment. Preserve the same key and exact
body when retrying a lost response; generate a new key for each new operation.

Rollback: stop new SC writes, roll back app code, keep additive SC tables/history/
receipts and runtime snapshot storage. Do not edit/drop old migrations or rewrite
legacy payloads. Do not point existing sessions at a replacement release or token
scope that cannot open their refs. Keep the old runtime available until affected
sessions can resume, or show a clear pinned-release unavailable state.
