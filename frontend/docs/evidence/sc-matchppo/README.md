# SC-MatchPPO frontend verification

Frontend source SHA: **`4b272632815347600990f22d03c62636cf19abb7`**.

The evidence commit adds documentation, logs and images only. The source tree used for the browser captures was frozen as this SHA; the five command checks below were then rerun against that committed SHA. See `local-checks.json` and the corresponding `.txt` logs.

Text logs normalize terminal color codes and line whitespace for repository review; test results and messages are preserved.

| Check | Result | Evidence class |
| --- | --- | --- |
| `npm run contracts:check` | PASS | Generated public DTO drift check |
| `npm run typecheck` | PASS | TypeScript |
| `npm run lint` | PASS, no warnings/errors | Frontend lint |
| `npm test -- --maxWorkers=3` | **294 tests / 39 files passed** | Includes 50 SC-specific client/component/hook tests |
| `npm run build` | PASS | Isolated production build, `.next-sc-final` |
| `npm run test:sc-matchppo:browser` | **24 / 24 passed** | 6 scenarios × 4 viewports, public HTTP protocol fixtures |
| `npm run test:simulation:browser` | **4 / 4 passed** | Existing JCST bookmark/inspection/reload/keyboard regression, protocol fixtures |
| `npm run test:sc-matchppo:live` | **NOT RUN — M2_INTEGRATION_PENDING** | Requires integrated AIMS origin and the owner-provided runtime/checkpoint |

Windows verification used Node 24.20.0 and system Microsoft Edge. The existing JCST suite initially could not launch because its video helper was missing; installing Playwright FFmpeg locally in the workspace resolved that environment dependency. Its unchanged tests then passed. No backend or shared runtime was modified.

## What the screenshots prove

Every PNG is an actual browser capture of the production UI components using the labelled synthetic **public protocol fixture**. They are not checkpoint/parity evidence. `screenshots.json` records every file's SHA-256 and dimensions.

Viewports: desktop 1440×900, 1920×1080, 2560×1440 and narrow 390×844. Full-page images can be taller than their viewport; modal captures use the viewport so the dialog remains readable. Automated assertions check page width, keyboard focus return, real WebGL rendering, six selected-line station IDs and fallback behavior.

| Suffix, following the viewport prefix | Captured state |
| --- | --- |
| `dispatch` | Initial session, server metrics, 24 machines |
| `review-wait` | REVIEW drawer, WAIT, editable matching and preview |
| `assignment-error` | Server 422, preserved reason/matching and inline violation |
| `machine-repair` | Selected machine restored after dispatch, current CM job |
| `recovery-pending` | Lost response retained across reload; explicit same-key recovery |
| `stale-review` | 409, refreshed authoritative proposal, explicit review gate |
| `dropout-48` | Hour 48, sensor coverage 12→4, separate dropout/not-instrumented labels |
| `line-3d` | Six API-ordered stations, three technician identities, retained AIMS models |
| `compare` | SC-MatchPPO / Dynamic Priority, shared hour/seed and supplied window metrics |
| `what-if` | Original / alternative from the same source hour, separately gated dispatch |
| `runtime-unavailable` | Safe unavailable/VIEWER state, no fabricated session |

## Producer and release boundary

- Base `frontend-redesign@f8ebf7cbbd78d31b944b168b4a37174893f68489`.
- Backend PR [#76](https://github.com/bachng23/reinforcement-learning-cnc/pull/76), checked at `2b6d8b7c59490e5379340d1ae149b99e5cad2c33`.
- Target advanced to `66099030c54675db20522958040504a8d7cf68ed` during handoff, merging #76 and [Flex acceptance #77](https://github.com/bachng23/reinforcement-learning-cnc/pull/77). No frontend files/public-schema fields changed in those target updates. The Flex ledger continues to mark actual runtime/staging checks blocked; its fixture-viewer checks do not replace product-UI or checkpoint-backed acceptance.
- Public OpenAPI **1.0.0**, schema/examples sourced from `691f46c0808bdaf2c7ecd6ac9dcf21ab52c82953` and unchanged at `2b6d8b7`.
- **M2_INTEGRATION_PENDING / M3_FLEX_SIGNOFF_PENDING**: no staging origin, owner checkpoint/private runtime source or joint browser release was supplied. No real integrated trace or Flex sign-off is claimed.
- The main entry stays on the existing JCST flow until real acceptance. There is no browser-to-internal-runtime path or real-mode fixture fallback.

Use [the integration/runbook document](../../sc-matchppo-workspace.md) for API mapping, local commands and the opt-in live acceptance procedure.
