# SC-MatchPPO integration acceptance

This is the Flex handoff after runtime PR75. Fixture checks are executable now.
Checkpoint-backed staging acceptance and the default-entry switch remain blocked
until the owner supplies the deployed release/trace and the partner API/UI exist.

Integration base: `frontend-redesign@f8ebf7cbbd78d31b944b168b4a37174893f68489`.
Branch: `integration/sc-matchppo-acceptance`, PR target `frontend-redesign`.
The producer contract and fixtures are pinned to Backend PR #76 commit `2b6d8b7c59490e5379340d1ae149b99e5cad2c33`.
Backend dependency: [PR76](https://github.com/bachng23/reinforcement-learning-cnc/pull/76).
Frontend dependency: [official brief](../../tasks/2026-12-02-frontend-sg-matchppo.md);
no SC-MatchPPO Frontend branch/PR was published when this handoff was prepared.
Partner confirmation of the pinned contract and integrated SHA is still required.

## Shared artifacts

- [Pinned public OpenAPI](../../../contracts/sc-matchppo-acceptance/openapi.json),
  [producer provenance and byte hashes](../../../contracts/sc-matchppo-acceptance/provenance.json).
- [37-case fixture manifest](../../../contracts/sc-matchppo-acceptance/manifest.json):
  new/RUNNING/REVIEW/COMPLETE, stable/dropout hour 48, busy jobs, PM/CM completion,
  constraint options, stale/role/timeout/release errors, event pagination and
  Compare/What-if. Frontend and Backend can consume the same JSON files.
- [Catalogue status](catalogue.json): both seeds are **not verified**, releaseId
  and actual markers are null. Expected values come from the contract only.
- [Mandatory matrix](matrix.md), [runbook](runbook.md), [verification](verification.md).
- [Fixture harness](../../../scripts/sc-matchppo/run-fixtures.mjs),
  [real runtime catalogue/trace tool](../../../scripts/sc-matchppo/verify-runtime.mjs),
  [public AIMS harness](../../../scripts/sc-matchppo/verify-aims.mjs),
  [migration wrapper](../../../scripts/sc-matchppo/verify-migrations.mjs).

## Evidence boundaries

Fixture API responses and the read-only fixture viewer are **synthetic contract
tests**, not AIMS application screens or physical-engine evidence. No fixture is
imported by either real-service harness. The fixture viewer is a partner inspection
tool, not a substitute for Frontend Dispatch/Factory/Dashboard acceptance.

Public schema validation uses the producer OpenAPI. Constraint reason examples
`skill_mismatch` and `technician_busy` are provisional until the real private
validator supplies its exact codes. The staging harness discovers denied options
and checks their actual reason counters; a missing anchor is blocked, not passed.

No private research source, checkpoint, service token or reference trace belongs
in this PR. Reference trace exports are refused inside the repository. Only
synthetic fixtures and sanitized summary evidence are committed.

M0 fixture/checklist and partner tooling are delivered. M1 HTTP/fixture-viewer
checks run; M1 product-UI checks await Frontend. M2/M3 remain blocked. **Default
entrypoint acceptance is not granted.** Existing JCST/Joint MBRL/Direct behavior,
business migrations and Backend/Frontend product code are unchanged.
