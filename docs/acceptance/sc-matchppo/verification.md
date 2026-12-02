# Verification on 2 December 2026

Tested harness SHA: `49c87dcafd10d496e9b9a1e271dedc2efa77ba87`.
Integration base: `f8ebf7cbbd78d31b944b168b4a37174893f68489`.
Producer M0 SHA: `873d16c3c0ed9f10b50812c6cb2b0b5ab7da8d9a`.
Actual checkpoint `releaseId`: **not supplied**. No integrated Backend/Frontend
runtime SHA or AIMS staging access was available. No catalogue is verified.

| Command from repository root | Scope | Result | Evidence |
| --- | --- | --- | --- |
| `node scripts/sc-matchppo/run-fixtures.mjs` | Synthetic fixtures and viewer | PASSED: 37 cases, 8 Node tests, 6 Chromium tests, temporary port closed | [Fixture ledger](evidence/fixture.json) |
| `node scripts/sc-matchppo/verify-runtime.mjs` | Owner runtime catalogue and private reference | BLOCKED, exit 2: owner runtime URL/token/release absent | [Runtime ledger](evidence/runtime-catalogue.json) |
| `node scripts/sc-matchppo/verify-aims.mjs` | Public AIMS staging API | BLOCKED, exit 2: URL/release/accounts/API/UI not available | [AIMS ledger](evidence/aims-staging.json) |
| `node scripts/sc-matchppo/verify-migrations.mjs` | Isolated PostgreSQL migration/legacy data | BLOCKED, exit 2: Backend SC migration not published | [Migration ledger](evidence/postgres-migrations.json) |

The fixture browser tests ran against installed Chromium/Edge on Windows at
1440×900 and 390×844. They verify the read-only **fixture viewer**, not Dispatch,
Factory Simulation, Dashboard, 3D or any checkpoint-backed product behavior.
No database was used by the fixture run. Owned server PID/port were journalled;
the wrapper verified that its port was closed. No development service was stopped.

Fixture tests validate all responses against the pinned OpenAPI, preserve producer
byte hashes, reject malformed request DTOs and exercise trace mismatch detection
(release, assignments, event IDs/hour, integer counters, floating KPI tolerances).
Evidence guards reject zero-assertion PASS and retain assertion failures.
The acceptance package dependency audit reported zero known vulnerabilities.

Raw fixture diagnostics live locally at
`artifacts/sc-matchppo-acceptance/49c87dcafd10d496e9b9a1e271dedc2efa77ba87/fixture/`.
No owner trace, private checkpoint, token, cookie or staging account was included.
All four ledger snapshots describe the same harness SHA; the following commit
only publishes this summary and those sanitized ledgers.

Exploratory fixture runs exposed a Playwright random-port re-evaluation issue and
an ambiguous HTML select label. Both were fixed before the final passing run.
Those failed setup runs are not counted as passing evidence.

## Remaining work before real acceptance

1. Backend PR76 must deliver session/persistence/migration and a read-only audit
   adapter, with confirmed OpenAPI and exact reason codes.
2. Frontend must publish its implementation/PR and routes/selectors for real
   operation, 2D/3D/WebGL fallback, two tabs, lost-response recovery and legacy links.
3. Owner supplies AIMS staging test scope/accounts, deployed releaseId and private
   versioned reference traces for both presets. Runtime restart and controlled
   timeout/unavailability windows remain owner-operated.
4. Integrate those revisions, run M2/M3 on the same SHA/release, retain sanitized
   expected/actual evidence and resolve every blocked/failed mandatory row.

M0 fixtures/checklist and executable partner tools are delivered. M1 product UI,
M2 and M3 are **not complete**. This PR does not authorize a default-entry switch.

## Review follow-up

The current fixture pin is Backend PR #76 commit `2b6d8b7c59490e5379340d1ae149b99e5cad2c33`. The previous ledgers above remain historical. The public API and runtime restart now report separate scopes. The full release matrix still requires product UI, staging and controlled-fault evidence.
