import hashlib
import os
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from sc_matchppo_runtime.api import PREFIX, app
from sc_matchppo_runtime.engine import ResearchEngine
from sc_matchppo_runtime.schemas import Scenario
from sc_matchppo_runtime.store import SnapshotStore

TOKEN = "integration-test-token-not-for-deployment"


def call(client, method, url, status=200, **options):
    result = client.request(method, PREFIX + url, **options)
    assert result.status_code == status, result.text
    return result.json()


def create(client, preset="dropout-50"):
    snapshot = call(client, "POST", "/snapshots", 201, json={"preset": preset})
    return snapshot, "/snapshots/" + snapshot["snapshotRef"]


def pairs(assignments):
    return [
        {
            "technicianId": assignment["technicianId"],
            "machineId": assignment["machineId"],
        }
        for assignment in assignments
    ]


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    if not all(
        os.getenv(key)
        for key in (
            "SC_MATCHPPO_RESEARCH_DIR",
            "SC_MATCHPPO_CHECKPOINT",
            "SC_MATCHPPO_CHECKPOINT_SHA256",
        )
    ):
        pytest.skip(
            "Run with the private checkout, checkpoint, and approved checkpoint SHA-256"
        )
    with pytest.MonkeyPatch.context() as env:
        env.setenv(
            "SC_MATCHPPO_DB",
            str(tmp_path_factory.mktemp("snapshots") / "runtime.sqlite"),
        )
        env.setenv("SC_MATCHPPO_SERVICE_TOKEN", TOKEN)
        with TestClient(
            app, headers={"Authorization": f"Bearer {TOKEN}"}
        ) as connection:
            yield connection


def test_snapshot_store_is_immutable_across_connections(tmp_path):
    path = tmp_path / "runtime.sqlite"
    store = SnapshotStore(path)
    original = {"releaseId": "test", "actions": []}
    ref = store.put(original)
    next_ref = store.put({"releaseId": "test", "actions": [[-1, 2, -1]]})
    assert ref != next_ref
    assert SnapshotStore(path).get(ref) == original
    assert SnapshotStore(path).put(original) == ref
    assert store.get("missing") is None


def test_bad_checksum_fails_before_loading(tmp_path):
    (tmp_path / "partial_sensing_dispatch").mkdir()
    (tmp_path / "experiments").mkdir()
    (tmp_path / "experiments/common.py").touch()
    checkpoint = tmp_path / "model.pt"
    checkpoint.write_bytes(b"invalid artifact")
    with pytest.raises(ValueError, match="SHA-256"):
        ResearchEngine(tmp_path, checkpoint, "0" * 64)


def test_contract_and_auth(client):
    assert client.get("/health").json() == {"status": "ok", "name": "SC-MatchPPO"}
    assert (
        client.get(
            PREFIX + "/capabilities", headers={"Authorization": "Bearer wrong"}
        ).status_code
        == 401
    )
    with TestClient(app) as anonymous:
        assert anonymous.get(PREFIX + "/capabilities").status_code == 401
    capabilities = call(client, "GET", "/capabilities")
    assert capabilities["name"] == "SC-MatchPPO"
    assert len(capabilities["releaseId"]) == len("sc-matchppo-") + 64
    assert (
        client.get("/openapi.json").json()["components"]["securitySchemes"][
            "HTTPBearer"
        ]["scheme"]
        == "bearer"
    )
    call(client, "GET", "/snapshots/" + "0" * 64, 404)
    assert (
        call(client, "POST", "/snapshots", 422, json={"checkpoint": "/private"})[
            "error"
        ]["code"]
        == "INVALID_REQUEST"
    )
    call(client, "POST", "/snapshots", 422, json={"seed": True})


def test_approve_reject_retry_and_restart(client):
    original, root = create(client)
    assert len(original["observation"]["machines"]) == 24
    assert [x["id"] for x in original["observation"]["lines"]] == [
        "L1",
        "L2",
        "L3",
        "L4",
    ]
    assert (
        sum(x["sensor"] is not None for x in original["observation"]["machines"]) == 12
    )
    assert "stage" not in original["observation"]["machines"][0]
    assert call(client, "GET", root) == original
    proposal = call(client, "GET", root + "/proposal")
    assert len(proposal["options"]) == 72
    assert proposal["assignments"] == []
    body = {"proposalId": proposal["proposalId"]}
    invalid = [{"technicianId": "T1", "machineId": "M1"}]
    error = call(
        client, "POST", root + "/advance", 422, json={**body, "assignments": invalid}
    )
    assert error["error"]["violations"] == {"pm_ineligible_age": 1}
    assert call(client, "GET", root) == original
    first = call(client, "POST", root + "/advance", json=body)
    next_path = "/snapshots/" + first["snapshotRef"]
    assert first["observation"]["hour"] == 1
    assert (
        call(client, "POST", next_path + "/advance", 409, json=body)["error"]["code"]
        == "PROPOSAL_MISMATCH"
    )
    assert call(client, "POST", root + "/advance", json=body) == first
    with TestClient(app, headers={"Authorization": f"Bearer {TOKEN}"}) as restarted:
        assert call(restarted, "GET", next_path) == first
        command = {
            "proposalId": call(restarted, "GET", next_path + "/proposal")["proposalId"]
        }
        assert (
            call(restarted, "POST", next_path + "/advance", json=command)[
                "observation"
            ]["hour"]
            == 2
        )


def test_overflow_duplicates_what_if_and_concurrent_retry(client):
    _, path = create(client, "stable-50")
    saw_overflow = False
    saw_nonempty = False
    for _ in range(24):
        proposal = call(client, "GET", path + "/proposal")
        body = {"proposalId": proposal["proposalId"]}
        overflow = next(
            (
                option
                for option in proposal["options"]
                if option["reasons"] == ["shift_overflow"]
            ),
            None,
        )
        if overflow and not saw_overflow:
            error = call(
                client,
                "POST",
                path + "/advance",
                422,
                json={**body, "assignments": pairs([overflow])},
            )
            assert error["error"]["violations"] == {"shift_overflow": 1}
            saw_overflow = True
        if proposal["assignments"] and not saw_nonempty:
            saw_nonempty = True
            original = call(client, "GET", path)
            pair = pairs(proposal["assignments"])[0]
            error = call(
                client,
                "POST",
                path + "/advance",
                422,
                json={**body, "assignments": [pair, pair]},
            )
            assert error["error"]["violations"] == {
                "duplicate_machine": 1,
                "duplicate_technician": 1,
            }
            equal = call(
                client,
                "POST",
                path + "/what-if",
                json={**body, "assignments": pairs(proposal["assignments"])},
            )
            assert equal["primary"] == equal["baseline"]
            changed = call(
                client, "POST", path + "/what-if", json={**body, "assignments": []}
            )
            assert changed["primary"]["steps"][0]["assignments"]
            assert changed["baseline"]["steps"][0]["assignments"] == []
            assert call(client, "GET", path) == original
            with ThreadPoolExecutor(2) as pool:
                futures = [
                    pool.submit(call, client, "POST", path + "/advance", json=body)
                    for _ in range(2)
                ]
                assert futures[0].result() == futures[1].result()
        step = call(client, "POST", path + "/advance", json=body)
        path = "/snapshots/" + step["snapshotRef"]
        if saw_overflow and saw_nonempty:
            break
    assert saw_overflow and saw_nonempty


@pytest.mark.parametrize("preset", ["stable-50", "dropout-50"])
def test_full_compare_matches_private_reference(client, preset):
    from partial_sensing_dispatch.tapes import run_audited_rollout

    snapshot, path = create(client, preset)
    engine = app.state.service.engine
    result = call(client, "POST", path + "/compare", json={})
    assert result["startHour"] == 0 and result["endHour"] == 96
    scenario = Scenario.model_validate(snapshot["scenario"])
    pack = engine.pack(scenario)
    for name, policy in [
        (
            "primary",
            engine.make_sc(
                engine.agent, use_local_bayes_belief=engine.use_local_belief
            )[0],
        ),
        ("baseline", engine.make_baseline(pack["config"])),
    ]:
        reference_plans = []

        def capture(
            plant, observations, hour, policy=policy, reference_plans=reference_plans
        ):
            plan = policy(plant, observations, hour)
            reference_plans.append(plan[0].tolist())
            return plan

        reference = run_audited_rollout(pack, capture, warmup_hours=0)["aggregate"]
        assert reference["viol_total"] == 0
        lane = result[name]
        samples = lane["steps"]
        assert [step["hour"] for step in samples] == list(range(96))
        for step, plan in zip(samples, reference_plans, strict=True):
            expected = [
                {"technicianId": f"T{i + 1}", "machineId": f"M{machine + 1}"}
                for i, machine in enumerate(plan)
                if machine >= 0
            ]
            assert pairs(step["assignments"]) == expected
            costs = step["metrics"]["costs"]
            assert costs["total"] == sum(
                value for key, value in costs.items() if key != "total"
            )
        metrics = lane["windowMetrics"]
        assert metrics["costs"]["total"] == reference["cost_mean"]
        assert metrics["availability"] == pytest.approx(
            reference["fleet_availability_mean"]
        )
        assert metrics["lineShutdownHours"] == reference["line_shutdown_hours_mean"]
        assert metrics["pmStarts"] == reference["pm_starts_mean"]
        assert metrics["cmStarts"] == reference["cm_starts_mean"]
        events = [event for sample in samples for event in sample["events"]]
        assert len({event["id"] for event in events}) == len(events)
        cm_start = {
            event["jobId"]: event for event in events if event["type"] == "CM_STARTED"
        }
        completed = [event for event in events if event["type"] == "CM_COMPLETED"]
        assert completed
        for event in completed:
            assert (
                event["incidentId"]
                and event["incidentId"] == cm_start[event["jobId"]]["incidentId"]
            )
        expected_drop = 8 if preset == "dropout-50" else 0
        assert [
            event["hour"] for event in events if event["type"] == "SENSOR_LOST"
        ] == [48] * expected_drop
        assert (
            sum(m["sensorStatus"] == "DROPOUT" for m in lane["observation"]["machines"])
            == expected_drop
        )
        assert lane["observation"]["complete"]
        state = app.state.service.payload(scenario, reference_plans)
        complete_path = "/snapshots/" + app.state.service.store.put(state)
        assert (
            call(client, "GET", complete_path + "/proposal", 409)["error"]["code"]
            == "SIMULATION_COMPLETE"
        )
    assert call(client, "GET", path) == snapshot


def test_snapshot_rejects_release_mismatch(client):
    service = app.state.service
    payload = {
        **service.payload(Scenario(), []),
        "releaseId": hashlib.sha256(b"old-release").hexdigest(),
    }
    ref = service.store.put(payload)
    error = call(client, "GET", "/snapshots/" + ref, 409)
    assert error["error"]["code"] == "RELEASE_MISMATCH"
