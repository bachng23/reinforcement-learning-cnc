# SC-MatchPPO backend verification

Date: 2026-12-02. Integration base: `f8ebf7cbbd78d31b944b168b4a37174893f68489`
(frontend-redesign, merged runtime PR #75). Draft PR #76 targets that branch.
The final implementation commit SHA is recorded in the PR Verification section;
this file is included in that commit, so it does not embed its own SHA.

## Completed locally

| Command | Result |
| --- | --- |
| `npm test -- --runInBand` | 30 suites passed; 263 tests passed; 4 conditional tests skipped (2 suites). |
| `node tests/helpers/run-sc-matchppo-local.js` | 2 suites, 19 tests passed against real PostgreSQL 18 and authenticated HTTP. All 17 migrations applied to a fresh isolated schema. |
| `node scripts/export-sc-matchppo-contract.js --check` | Passed; generated OpenAPI reproducible. |
| `node scripts/export-sc-matchppo-examples.js --check` | Passed; public fixtures reproducible. |
| `node node_modules/prisma/build/index.js validate` | Passed. |
| `git diff --check` | Passed. |

The PostgreSQL runner starts/stops its own loopback cluster and removes its own
successful test directories. It does not use, seed, migrate or stop the developer's
database/services. The populated-upgrade test reconstructs migrations from the
exact base above, populates legacy research sessions/runs/artifacts/audits, applies
the additive migration, then checks old row fingerprints and migration checksums.

HTTP coverage includes DB-authoritative roles and owner scope; unique AIMS IDs for
shared runtime refs; manual REVIEW without an hour advance; AUTO/approve/override;
WAIT and rejected matching; revision and proposal conflicts; exact receipt replay
after newer commands; same-key and distinct-key races; filtered/watermarked
pagination; persisted reads while runtime is offline; rollback on malformed runtime
output and audit failure; post-runtime role/deactivation checks; preview fencing;
Compare/What-if window metrics and source purity; a 96-hour run with dropout at 48,
PM/CM completion, and immutable-table constraints. Legacy route/schema checks pass.

The runtime fixture is an authenticated HTTP server reached through the merged
`createSCMatchPPOClient`, not a mock of that client. It is explicitly synthetic
protocol evidence, not checkpoint, physical-engine or policy-parity evidence.

## Pending joint acceptance

M0 contract and M1 fixture API/DB checks are available. Backend Compare/What-if and
legacy compatibility checks are implemented, but M2 and joint M3 are pending:
no staging runtime origin/service credential/release configuration is available.
No actual private checkpoint run or owner-managed runtime restart is claimed.
CI status must be read on the PR for the final SHA; local tests do not establish
the repository's complete cross-project gate.

Follow [the runbook](sc-matchppo-integration.md) for both presets and the restart
smoke procedure. Record real session IDs, release ID, output reports, joint Flex
acceptance and CI at the final SHA before enabling a new default entrypoint.
The default entrypoint is unchanged. Fixtures contain no private model material.
