# Mandatory acceptance matrix

All real-stack rows require one integrated Backend/Frontend commit and the
owner-approved release. `PASSED` on fixture scope does not satisfy a staging row.

| ID | Scope | Required assertions and evidence | Current status |
| --- | --- | --- | --- |
| F0 | Fixture | 37 examples validate against pinned OpenAPI; exact producer byte hashes; null sensor readings; request DTO negatives | PASSED |
| F1 | Fixture | HTTP envelope/status checks; read-only viewer shows 24 machines, REVIEW and 8 dropout markers; desktop/mobile; closed owned port | PASSED |
| R0 | Runtime | stable-50/991234321: 96 hours, initial/final 12 sensors, no loss events, completion and denied-option anchors | BLOCKED: owner runtime/release missing |
| R1 | Runtime | dropout-50/991234321: 12 to 4 at hour 48, eight unique lost-machine IDs, completion and constraint anchors | BLOCKED: owner runtime/release missing |
| S0 | Staging UI | Start, Step/Run, incident/dropout, open exact machine ID, approve, PM and CM completion, reload same hour/history | BLOCKED: API/UI/staging missing |
| S1 | Staging UI | Valid override and WAIT; committed response updates map/Activity/KPI; keyboard and desktop/small screen | BLOCKED: Frontend missing |
| S2 | Staging API | duplicate technician/machine, skill, busy, shift overflow and PM ineligible: exact 422 INVALID_ASSIGNMENTS and reason counter; source revision/hour/events unchanged | BLOCKED: real API/denied-option anchors missing |
| S3 | Staging API/browser | Two commands at same revision have exactly one winner; no assumed winning tab; replay winner receipt after later write | BLOCKED: API/staging missing; browser portion awaits UI |
| S4 | Staging browser | Drop response after server commit, retry exact key/body, one durable effect | BLOCKED: UI/network-loss journey missing |
| S5 | Staging runtime | Owner restarts runtime while retaining SQLite; same pinned release and cached session; continue stored snapshot | BLOCKED: owner restart window required |
| S6 | Staging Compare | Both presets, same release/seed/noise/hour window; all hourly assignments, event IDs/hours and integer counts exact; KPI tolerance documented; per-KPI deltas | BLOCKED: reference traces missing |
| S7 | Staging What-if | Current proposal/revision; equal first action yields identical raw lanes; WAIT changes first action; both continue SC-MatchPPO; source GET/events unchanged | BLOCKED: real API/staging missing |
| S8 | Staging DB | Source snapshot/revision/observation history/decision audit unchanged by trials; race/rollback atomicity and actor correctness | BLOCKED: Backend DB audit adapter/migration required |
| S9 | Staging permissions | ENGINEER writes; VIEWER denial; non-owner hidden reads; unauthenticated 401; receipts do not bypass current auth | BLOCKED: test accounts/API missing |
| S10 | Staging faults | Controlled timeout 504 and unavailable release 503, retained current state; no hidden fallback | BLOCKED: owner-controlled fault window required |
| S11 | Staging history | Stable ascending event sequence and machine history pagination; no duplicate IDs/hours; horizon 96 rejects advance without mutation | BLOCKED: real API missing |
| S12 | Staging UI | 2D 24 machines; 3D six stations of selected line; alternate layout; WebGL unavailable fallback | BLOCKED: Frontend implementation/selectors required |
| S13 | Integrated legacy | JCST and Joint MBRL/Direct bookmarks retain original data/entrypoints | BLOCKED: integrated Frontend routes required |
| D0 | PostgreSQL | Fresh deploy and populated legacy-session upgrade; old session/revision/audit fingerprints unchanged; schema cleanup | BLOCKED: SC migration not published |

The AIMS driver already contains executable approve/override, completion, history,
race, receipt, stale, matching constraints, Compare and What-if checks. Browser
product selectors, controlled faults and DB audit checks are explicit dependency
gaps, not passing placeholder tests. M3 cannot grant default rollout while any
mandatory staging row is blocked or failed.
