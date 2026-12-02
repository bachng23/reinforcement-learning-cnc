# SC-MatchPPO workspace: integration and acceptance

## Scope and integration basis

- Frontend base: `frontend-redesign@f8ebf7cbbd78d31b944b168b4a37174893f68489` ([runtime PR #75](https://github.com/bachng23/reinforcement-learning-cnc/pull/75)).
- Consumer branch: `frontend/sc-matchppo-workspace`, target `frontend-redesign`.
- Public producer: `backend/sc-matchppo-integration@2b6d8b7c59490e5379340d1ae149b99e5cad2c33`, [Backend PR #76](https://github.com/bachng23/reinforcement-learning-cnc/pull/76), AIMS OpenAPI **1.0.0**. This head adds an opaque history event watermark; its public OpenAPI/examples are byte-identical to the schema source `691f46c0808bdaf2c7ecd6ac9dcf21ab52c82953`. The frontend treats cursors as opaque and does not reconstruct their fields.
- During handoff, target `frontend-redesign` advanced to `66099030c54675db20522958040504a8d7cf68ed`, merging Backend #76 and [Flex acceptance #77](https://github.com/bachng23/reinforcement-learning-cnc/pull/77). Those changes do not modify frontend files or the consumed public schema. Flex's shared catalogue still explicitly marks runtime/staging acceptance blocked because owner release/checkpoint and access were not supplied. The original requested source base remains `f8ebf7c`; the PR's published Files changed was checked to contain frontend files only.
- The exact public schema is vendored in `contracts/sc-matchppo/openapi.json`; `contracts:check` checks reproducible generated types. No Backend/Flex implementation changes belong to this PR.
- No separate approved Dispatch/3D checkout or staging URL was available. The user authorized the source choice. Dispatch reuses the base AIMS AppShell/control panels; 3D selectively reuses AIMS models, OrbitControls, technician routing, markers and fullscreen from `main@7ad33c40e9a21022dfde1774fc897cda273f5982` (`components/simulation/factory-preview-scene.tsx`). Six-station geometry is illustrative; identity, line membership, ordering, status and assignments are public API data.
- Runtime/checkpoint installation and internal authentication remain Backend/Flex owned. The browser uses only `/api/v1/research/sc-matchppo`; it never receives a service credential or imports a production fixture.

## Route / component / API mapping (M0)

| Screen | Route | Retained language / component | Public API |
| --- | --- | --- | --- |
| Dispatch Simulator | `/dispatch-simulator` | AIMS AppShell, compact playback, `SCWorkspace` | capabilities, create/read session, commands, events |
| Factory Simulation | `/sc-matchppo/factory` | `SCFactory`, existing AIMS 3D models/camera, 2D topology | same authoritative session; 24 machines / 4 lines / 3 technicians |
| Dashboard | `/sc-matchppo/dashboard` | `SCMetricsPanel`, technician commitments | session observation metrics and active jobs |
| Decision Center | `/sc-matchppo/decisions` | existing focus-contained `ReviewDialog`, `SCAssignmentEditor` | pending proposal options/reasons, approve/override commands |
| Machine drawer | selected machine on any factory route | `SCMachineDrawer`, accessible sensor samples | `/machines/:machineId/history`, paginated events |
| Activity | `/sc-matchppo/activity` | `SCActivity`, text + status colors | `/events` opaque cursor pages |
| Compare controllers | `/sc-matchppo/compare` | two lanes, hourly chart/slider and raw KPI table | explicit POST `/comparisons` |
| What-if | `/sc-matchppo/what-if` | same two-lane chart, separate preview/dispatch | explicit POST `/what-if`, then optional separately confirmed command |

All routes use generated public DTOs through `lib/sc-matchppo/client.ts`. UI-only geometry, view selection and pending intent types do not duplicate the public contract. `session`, `line`, `mode`, `machine`, `incident`, `job`, `eventType`, `draftProposal`, repeated `assignment`, `analysisHour` and `metric` are URL state. Selection survives view changes; incompatible proposal drafts are ignored. Browser back to another session cancels prior reads.

Light wireframe:

```text
AIMS sidebar | screen title                     New session
             | server hour / state / speed / Step / Run / Refresh
             | views + session/revision/seed + sensor coverage
             | pending proposal -> Review assignments drawer
             | KPI window / technician commitments
             | 24-machine 2D grid OR selected-line 6-station 3D
             | Activity -> selected machine / incident / job
             | provenance + original JCST / legacy navigation
```

## Data and mutation rules

- `hour` is authoritative; one physical step is the server's `stepSeconds=3600`. Manual advance opens REVIEW at the same hour. Approve/override advances one hour. Reload and route opening perform GETs only and always pause playback. Playback serializes advances and stops at REVIEW, COMPLETE, read failure and optionally a new incident or signal loss.
- Before any POST, record actor, exact request body, basis and idempotency key in session storage. A synchronous lock prevents a second command. A network/timeout/unknown outcome retains the intent; **Recover same request** reuses its exact key/body. Remount never retries automatically. If storage cannot record recovery, no POST is sent. A successful receipt followed by a failed GET remains recoverable.
- 409 clears the rejected intent, refetches the authoritative session, pauses and requires an explicit review. No code substitutes a fresh revision and automatically resubmits. 422 retains the current proposal, selected matching and reason. Unauthorized/runtime errors show safe client copy; private runtime messages are never rendered. Request IDs are available for support.
- An unresolved intent in another session blocks new mutations until recovered. Actor/role changes fence old responses. Abort signals and epoch checks protect unmount, refresh and URL/session changes.
- Event/history reads follow opaque cursors to completion, verify session/revision/hour, detect cursor cycles and conflicting duplicates, and start from a fresh cursor on refresh. They never update session state or replay a command. If another writer advances during a page walk, show a context error and use **Refresh** to load the current session before retrying history.
- Editor choices come from server `options`, `allowed` and `reasons`; UI checks only matching uniqueness and membership. Commands send technician/machine pairs only, never read-only kind/duration fields. WAIT starts no new job; current server jobs remain visible.
- Metrics are displayed, not reconstructed. Null is “Not provided”; real zero remains zero. Availability percentage and explicit primary-minus-baseline differences are display conversions. Sensor nulls/missing hours break series; no inferred health/risk/RUL/forecast is added. Public channel units are unspecified, so charts say “API units”.
- Compare uses SC-MatchPPO vs Dynamic Priority. What-if uses original vs alternative SC-MatchPPO matching from the same REVIEW hour. Render `windowMetrics`, not cumulative final observation metrics. Validate release/session/source/hour/policy/window provenance. Trial results never replace the source. There is no analysis GET endpoint: the last response may be cached under actor/session/kind, is provenance checked, and reload never reruns it. Stale results remain readable but cannot dispatch.
- Current JCST, Joint MBRL/Direct and legacy routes remain intact. The root entry stays `/overview` by default. `SC_MATCHPPO_DEFAULT_ENTRY=true` is an **acceptance-gated deployment setting** to cut the root over to Dispatch only after real integrated sign-off.

## Local verification / M1 demo

From `frontend` using Node/npm:

```sh
npm ci
npm run contracts:check
npm run typecheck
npm run lint
npm test -- --maxWorkers=3
npm run build
npm run test:sc-matchppo:browser
```

For a system Edge install, set `OPERATIONS_BROWSER_EXECUTABLE` to its executable path before the browser command. The browser config starts an isolated Next dev server on **3126**. It intercepts only the public HTTP boundary with labelled test fixtures; normal dev/production routes do not load these fixtures.

The test fixture `tests/fixtures/sc-matchppo/protocol.json` was generated from the producer's synthetic protocol helper at `691f46c` (only its canonical JSON dependency was inlined in a local generation helper). It explicitly is **not** a learned checkpoint, engine-parity trace or production fallback. Public examples are retained separately. The test harness supplies malformed assignments, stale revisions and dropped responses intentionally.

Browser scenarios cover Start → REVIEW → 422 → confirmed dispatch → current CM work → completion → reload; exact-key recovery after a lost response; stale review; dropout 12→4 at hour 48; all six API-ID 3D stations, line switching and forced WebGL fallback; Compare/What-if source preservation; unavailable and VIEWER states. Viewports: 1440×900, 1920×1080, 2560×1440 and 390×844. See `evidence/sc-matchppo` for actual M1 screenshots and the verification record for the tested SHA.

## Real integration / M2–M3 handoff

Run against the integrated frontend using the Backend public API, PostgreSQL and the owner-provided pinned SC runtime/release. Do not point the browser at the internal runtime URL.

```sh
# Set SC_MATCHPPO_AIMS_ORIGIN to the integrated frontend origin.
# Provide an ENGINEER browser storage state via SC_MATCHPPO_AUTH_STATE,
# or SC_MATCHPPO_USERNAME / SC_MATCHPPO_PASSWORD in the local environment.
npm run test:sc-matchppo:live
```

The opt-in live suite refuses to run without the origin and never installs interception/fallback fixtures. It creates dropout-50 seed 991234321, manually reviews 50 hours, inspects a real failed machine, requires a real PM/CM completion, checks hour-48 sensor coverage, captures actual screenshots and verifies read-only reload. Traces are off for this suite to keep login credentials out of trace artifacts. Session cleanup follows the server's retention policy: the public v1 contract does not expose DELETE. Do not invent cleanup endpoints.

Before sign-off, Backend/Flex must jointly confirm the pinned release and validate a real browser flow including an override, multi-page history and same-seed Compare/What-if, along with narrow-screen, keyboard and 3D checks. Record the frontend, Backend and runtime SHAs, environment/release and real screenshots. Then, and only then, enable the root entry setting.

**Status boundary:** M1 component/HTTP-fixture evidence does not establish M2 checkpoint-backed acceptance or M3 Flex sign-off. The supplied environment has no staging origin, owner checkpoint or private runtime source. These are external producer dependencies, not waived requirements. See the PR Dependencies and verification record for exact outstanding checks.
