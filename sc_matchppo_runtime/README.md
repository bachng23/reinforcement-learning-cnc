# SC-MatchPPO runtime for AIMS

SC-MatchPPO is the service name in AIMS for inference with the SG-MatchPPO research checkpoint. The owner runs the service on a private host. Express uses the internal API and gives the web app its own authenticated interface. The AIMS checkout contains the adapter, service contract, deployment files and tests. The host supplies the research source and checkpoint.

## Run the runtime

Use Python 3.12 and the locked CPU dependencies. Run these commands from the AIMS repository root. Set the two paths to the private checkout and the checkpoint approved for this release. Obtain the checkpoint SHA-256 from the corresponding release record. Use a fresh service token for each environment.

```sh
uv sync --frozen --project sc_matchppo_runtime
export SC_MATCHPPO_RESEARCH_DIR="/path/to/private/research-checkout"
export SC_MATCHPPO_CHECKPOINT="/path/to/approved/model.pt"
export SC_MATCHPPO_CHECKPOINT_SHA256="<approved-checkpoint-sha256>"
export SC_MATCHPPO_SERVICE_TOKEN="$(openssl rand -hex 32)"
export SC_MATCHPPO_DB="$PWD/data/sc-matchppo/snapshots.sqlite"
sc_matchppo_runtime/.venv/bin/python -m uvicorn sc_matchppo_runtime.api:app \
  --host 127.0.0.1 --port 8010 --limit-concurrency 8
```

For Docker, supply the same research directory, checkpoint path, SHA-256 and service token, then run `docker compose -f sc_matchppo_runtime/compose.yml up --build -d`. Compose binds the port to loopback and mounts the research modules and checkpoint read-only. The private paths must be readable by the container user. SQLite lives in the named `snapshots` volume. Build context contains only the adapter and its deployment dependencies.

For staging, place the runtime on the owner-managed host and connect the AIMS backend over a private network or an HTTPS ingress limited to the backend. Set `SC_MATCHPPO_URL` to the runtime origin and set `SC_MATCHPPO_SERVICE_TOKEN` in the backend deployment secrets. Use a separate service token and snapshot store for staging. The sample Express client is in [sc-matchppo-client.js](../backend/src/research/sc-matchppo-client.js). The public AIMS routes and user-facing session state use that client when implemented by the Backend task.

## Contract

`GET /health` checks startup. The runtime publishes its schema at `/openapi.json`. All methods under `/internal/v1/sc-matchppo` require `Authorization: Bearer <service-token>`. Each stateful response includes a `releaseId`.

| Method under the internal prefix | Input and result |
| --- | --- |
| `GET /capabilities` | Controller IDs, scenario presets, duration and release ID. |
| `POST /snapshots` | `{"preset":"dropout-50","seed":991234321}` returns hour 0 and an immutable `snapshotRef`. |
| `GET /snapshots/{ref}` | Restores by reference and returns the observation and the most recently committed hour. |
| `GET /snapshots/{ref}/proposal` | Returns the controller's recommendation and all technician–machine options with constraints. The proposal is tied to this snapshot. |
| `POST /snapshots/{ref}/advance` | Pass `proposalId` to apply the recommendation. Pass `assignments: [{technicianId, machineId}]` to override or `assignments: []` to WAIT. Invalid or stale inputs leave the source unchanged. |
| `POST /snapshots/{ref}/compare` | Optional `hours` from 1 to 96. Replays SC-MatchPPO and Dynamic Priority from hour 0 on the same scenario and noise. |
| `POST /snapshots/{ref}/what-if` | Pass `proposalId`, override `assignments` and optional `hours` from 1 to 16. Applies one alternate action and uses SC-MatchPPO on both branches thereafter. |

The presets use four lines of six machines, three technicians and four-hour shifts. Both begin with 12 instrumented machines. The dropout preset reduces coverage to four machines at hour 48. Each step covers `[hour, hour + 1)`. Health, proposal and branch trials leave the source snapshot unchanged. The runtime returns only observable machine state, approved sensor values, action choices, events and engineering metrics. Missing readings are JSON `null`. Cost units belong to the simulator.

The runtime verifies the checkpoint SHA-256 and loads it on CPU through the private reference loader with tensor-only loading enabled. The release ID binds the source, checkpoint, scenario geometry, adapter and numerical environment. Keep the original release available for existing snapshots. A request to open a snapshot from a different release returns `409 RELEASE_MISMATCH`.

Snapshots contain inputs and committed actions in runtime-owned storage. The service reconstructs the plant, recurrent memory and calibration state by replaying the bounded history. A retry with the same snapshot and action returns the same child reference. The AIMS backend stores its current reference and advances it atomically against its own session revision. The backend owns arbitration when two tabs choose different actions from the same snapshot.

## Verify and hand off

Run the Python suite with the three private input variables above. The checkpoint-backed cases exercise proposal validation, retry, restore, What-if and full 96-hour parity against the private reference for both presets and both controllers.

```sh
uv run --frozen --project sc_matchppo_runtime pytest -c sc_matchppo_runtime/pyproject.toml sc_matchppo_runtime/tests
npm --prefix backend test -- --runInBand sc-matchppo-client.test.js
export SC_MATCHPPO_URL=http://127.0.0.1:8010
node scripts/smoke-sc-matchppo.js
```

Share the OpenAPI document and a staging release ID with the team. Run `node scripts/smoke-sc-matchppo.js /path/to/private/trace-output` to export reference assignments, sensor loss events and metrics for the stable and dropout presets. Share the generated traces through the team's private handoff. Generate them against the deployed release so Flex can compare runs on the same numerical environment.
