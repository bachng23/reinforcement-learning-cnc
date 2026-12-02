# SC-MatchPPO acceptance runbook

Use the fixed integration base `f8ebf7cbbd78d31b944b168b4a37174893f68489`.
Fixture and real-service evidence are separate. All results record actual HEAD;
commit harness changes before producing final evidence. Use Node 22.22.2+ for
the repository's full gates. This test package has its own lockfile.

## 1 Prepare shared fixtures

From the repository root, PowerShell:

```powershell
Push-Location tests/sc-matchppo-acceptance
npm ci
npx playwright install chromium
Pop-Location
node scripts/sc-matchppo/generate-fixtures.mjs --check
node scripts/sc-matchppo/run-fixtures.mjs
```

For an installed Edge browser, optionally set OPERATIONS_BROWSER_EXECUTABLE to
its executable path. The command uses an owned temporary loopback port, checks
eight contract/trace/evidence tests and six Chromium fixture tests, and verifies
the server port closed. It writes logs/JSON below
`artifacts/sc-matchppo-acceptance/<SHA>/fixture/`. The inspection viewer is not
the AIMS product UI. Fixture CI requires no database or repository secrets.

Regenerate fixtures with `node scripts/sc-matchppo/generate-fixtures.mjs`.
Update the producer snapshot only after Backend/Frontend agreement: change the
explicit SHA in export-producer.mjs, export, regenerate, and review the diff.
The current OpenAPI files are public producer artifacts, not private model traces.

## 2 Owner runtime catalogue and private trace

The owner deploys the real service using
[runtime instructions](../../../sc_matchppo_runtime/README.md). Keep separate
staging service credentials and SQLite storage. Provide SC_MATCHPPO_URL,
SC_MATCHPPO_SERVICE_TOKEN and SC_ACCEPTANCE_EXPECTED_RELEASE_ID through secure
environment configuration, not source files or PR comments.

```powershell
node scripts/sc-matchppo/verify-runtime.mjs
# Owner only: export into a private directory OUTSIDE this repository.
node scripts/sc-matchppo/verify-runtime.mjs --export-private C:\PrivateHandoff\sc-matchppo
```

The harness uses only seed 991234321, both presets and a bounded 96-hour window;
there is no automatic seed search or fixture fallback. It checks geometry,
initial/final coverage, hour-48 loss IDs/count, completion and an option anchor.
To search further, first agree the seed count/wall-time budget, then retain the
full attempted seed list and failures. Do not call the proposed seed verified
merely because the source says its expected coverage is 50%.

Original `node scripts/smoke-sc-matchppo.js PRIVATE_DIR` exports compact traces.
Those lack hourly event IDs and are insufficient for complete ID parity. The new
private export is `aims-sc-matchppo-trace/1`, preserving every hour's assignments,
event IDs, job/incident references and metrics. No raw private trace is committed.
The owner should export from the exact approved deployed release and privately
hand off the directory/hash and releaseId.

## 3 AIMS staging prerequisites and API run

Backend [PR76](https://github.com/bachng23/reinforcement-learning-cnc/pull/76) must
implement its pinned public API and PostgreSQL persistence. Frontend must expose
SC-MatchPPO on the agreed integrated SHA. The owner supplies:

- AIMS_BASE_URL: HTTPS staging origin, or explicit loopback HTTP for isolated tests.
- SC_ACCEPTANCE_EXPECTED_RELEASE_ID and SC_ACCEPTANCE_REFERENCE_DIR from the owner.
- AIMS_ENGINEER_USERNAME/PASSWORD and AIMS_VIEWER_USERNAME/PASSWORD; alternatively
  scoped AIMS_ENGINEER_TOKEN / AIMS_VIEWER_TOKEN through secure environment setup.
- Dedicated test DB/schema and approved test-user owner scope. Never a development
  DB. Service token remains on Express/owner runtime, not in browser configuration.
- Controlled restart/fault windows and a read-only DB audit adapter/export for
  snapshot, actor, receipt, decision and event-history consistency.

```powershell
node scripts/sc-matchppo/verify-aims.mjs
```

The driver has a 20-minute deadline, 120-second per-request timeout and 1500-request
budget. It executes MANUAL sessions to hour 96, approve and WAIT override, PM/CM
completion joins, cached reload, coverage/null readings, pagination, race/replay,
denied matching constraints, Compare and What-if. No runtime service URL/token
is accepted from browser payloads. It never imports fixture data.

Constraint options supply real reason codes. Default aliases include unqualified_skill,
skill, skill_mismatch, skill_incompatible; technician_busy, worker_busy, busy;
shift_overflow; pm_ineligible_age. If the private validator uses other codes,
agree a verified mapping via SC_ACCEPTANCE_CONSTRAINT_REASON_MAP JSON. Do not
accept arbitrary 4xx as enforcement. Missing options within 48 physical hours
are blocked anchors and require bounded additional search/owner trace.

## 4 Restart, faults and source audit

The API race check writes `restart-resume.json` in its private artifact folder.
The owner restarts the runtime, retains its SQLite store and approved release,
then runs:

```powershell
node scripts/sc-matchppo/verify-aims.mjs --resume PATH_TO_PRIVATE_restart-resume.json
```

The resume command runs only readiness and the restart check. It reads the
unchanged cached session and advances the original snapshot exactly one hour.
Its evidence is written to the separate `aims-runtime-resume` scope. The harness does not restart remote services
or execute arbitrary operator shell commands. Runtime/Release unavailability and
timeouts need an owner-controlled fault window; these remain blocked until that
adapter is agreed. Public source GET/events preservation is checked now; DB
snapshot/decision-audit preservation requires the separate Backend DB adapter.

Browser product checks must use real AIMS auth and selectors from the implemented
UI. To test lost response, let the real POST commit then interrupt only its browser
response and retry the same logical action. A receipt API replay alone is not
evidence for that browser fault. Do not replace runtime with fixtures in M2/M3.

## 5 Fresh and populated legacy upgrade

When Backend's SC migration exists, install backend dependencies and set explicit
TEST_DATABASE_URL ending `_test` or `_ci`. Set MIGRATION_BASE_SHA to the exact PR
base SHA, never a moving main ref. Then:

```powershell
node scripts/sc-matchppo/verify-migrations.mjs
```

This runs migration history/fresh/upgrade checks, the populated JCST-context
regression and the SC-MatchPPO PostgreSQL suite, including the populated upgrade
from the SC integration base. Set `JCST_PYTHON` if Python is installed outside
`ai_services/.venv`.
Cleanup uses the owned schema journal, including the existing `--cleanup` helper.
SC-specific DB actor/audit assertions still require Backend's table adapter.

## 6 Evidence and release gate

Exit 0 means all assertions in that scope passed, 1 means failure, 2 means blocked
prerequisites. Each check records a scope and actual SHA. No assertions means no
PASS. The public API driver reports its own scope and can finish BLOCKED when
inputs for one of its cases are missing. Use the mandatory matrix to review the
separate browser, restart, controlled-fault, DB audit and migration evidence
before granting default rollout. Existing CI gates stay intact.

Match releaseId, preset, seed and window exactly. Machine/technician IDs,
assignments, duration, event ID/order/hour and integer counts match exactly.
Only floating KPI values use `abs(a-b) <= 1e-8 + 1e-6 * max(abs(a),abs(b))`.
Public ID namespace wrappers may be decoded by the pinned producer's documented
format; the underlying identity must match. Never discard mismatching IDs.

Keep raw traces, cookies, tokens, usernames and staging access details private.
Commit only synthetic fixture data and sanitized scope/status/count/hash summaries.
On failure save logs/trace locally and redact before sharing. The local fixture
wrapper kills only its journal-owned server and checks its temporary port closed.
Staging drivers own no remote process/database and leave sessions as test evidence;
the owner resets only their dedicated test scope after archiving evidence. After
an OS forced kill use the exact ownership journal; never broadly kill Node/Docker.

Do not enable the default SC-MatchPPO entrypoint until every mandatory matrix row
passes on the same integrated SHA and release and the owner accepts the handoff.
