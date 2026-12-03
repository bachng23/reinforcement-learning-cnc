import hashlib
import io
import os
import platform
import sys
from pathlib import Path

from .schemas import Pair, Scenario
from .store import fingerprint

NAME = "SC-MatchPPO"
HORIZON = 96
DROPOUT_HOUR = 48
COST_FIELDS = {
    "pm": "pm_cost",
    "cm": "cm_cost",
    "machineDowntime": "single_downtime_cost",
    "lineShutdown": "line_shutdown_penalty",
    "setup": "setup_cost",
    "total": "total_cost",
}


class RuntimeErrorResponse(Exception):
    def __init__(self, status: int, code: str, details: dict | None = None):
        super().__init__(code)
        self.status = status
        self.code = code
        self.details = details or {}


def metrics_window(steps: list[dict]) -> dict:
    hours = len(steps)
    return {
        "hours": hours,
        "pmStarts": sum(step["pmStarts"] for step in steps),
        "cmStarts": sum(step["cmStarts"] for step in steps),
        "lineShutdownHours": sum(step["lineShutdownHours"] for step in steps),
        "machineDowntimeHours": sum(step["machineDowntimeHours"] for step in steps),
        "availability": sum(step["availability"] for step in steps) / hours
        if hours
        else None,
        "costs": {
            key: sum(step["costs"][key] for step in steps) for key in COST_FIELDS
        },
    }


class ResearchEngine:
    """Call the private reference implementation in a dedicated CPU process."""

    def __init__(self, research_dir: Path, checkpoint: Path, expected_hash: str):
        research_dir = research_dir.resolve(strict=True)
        package_dir = research_dir / "partial_sensing_dispatch"
        common = research_dir / "experiments" / "common.py"
        if not package_dir.is_dir() or not common.is_file():
            raise ValueError(
                "SC_MATCHPPO_RESEARCH_DIR must contain the private research source"
            )
        checkpoint_bytes = checkpoint.read_bytes()
        checkpoint_hash = hashlib.sha256(checkpoint_bytes).hexdigest()
        if checkpoint_hash != expected_hash:
            raise ValueError(
                "SC-MatchPPO checkpoint SHA-256 does not match its release"
            )

        sys.path.insert(0, str(research_dir))
        import experiments.common as reference
        import numpy as np
        import partial_sensing_dispatch as source
        import scipy
        import torch
        from partial_sensing_dispatch.config import (
            DEFAULT_PM_DUR,
            PlantConfig,
            ScenarioSpec,
        )
        from partial_sensing_dispatch.heuristics import make_dynamic_priority_policy
        from partial_sensing_dispatch.rl_ppo import make_ppo_policy
        from partial_sensing_dispatch.tapes import make_base_bank, make_scenario_pack

        if (
            Path(reference.__file__).resolve() != common
            or Path(source.__file__).resolve().parent != package_dir
        ):
            raise ValueError("SC-MatchPPO loaded a different research checkout")
        # Apply safe tensor-only loading even if the private reference loader sets weights_only=False.
        os.environ["TORCH_FORCE_WEIGHTS_ONLY_LOAD"] = "1"
        self.agent, self.arm_config, self.use_local_belief = (
            reference.load_saved_checkpoint(io.BytesIO(checkpoint_bytes))
        )
        self.config = PlantConfig(
            n_lines=4, mach_per_line=6, n_workers=3, pm_dur_table=DEFAULT_PM_DUR[:3]
        )
        self.agent.rebind_plant(self.config)
        self.np = np
        self.plant_type = source.CoupledLinePlant
        self.scenario_type = ScenarioSpec
        self.make_tape = make_base_bank
        self.make_pack = make_scenario_pack
        self.make_sc = make_ppo_policy
        self.make_baseline = make_dynamic_priority_policy
        source_files = [*package_dir.rglob("*.py"), common]
        runtime_dir = Path(__file__).resolve().parent
        self.release_id = "sc-matchppo-" + fingerprint(
            {
                "checkpoint": checkpoint_hash,
                "config": self.config.to_dict(),
                "source": {
                    str(file.relative_to(research_dir)): hashlib.sha256(
                        file.read_bytes()
                    ).hexdigest()
                    for file in source_files
                },
                "adapter": {
                    file.name: hashlib.sha256(file.read_bytes()).hexdigest()
                    for file in runtime_dir.glob("*.py")
                },
                "dependencies": [
                    np.__version__,
                    scipy.__version__,
                    str(torch.__version__),
                    platform.python_version(),
                    sys.platform,
                    platform.machine(),
                ],
            }
        )

    def pack(self, scenario: Scenario) -> dict:
        dropout = scenario.preset == "dropout-50"
        spec = self.scenario_type(
            scenario.preset,
            coverage=0.5,
            mask_mode="mid_dropout" if dropout else "random",
            dropout_hour=DROPOUT_HOUR if dropout else None,
            dropout_target_coverage=1 / 6 if dropout else None,
        )
        return self.make_pack(
            self.make_tape(1, HORIZON, scenario.seed, self.config),
            spec,
            self.config,
            mask_seed=(scenario.seed + 1) % (2**32),
        )

    def run(self, pack: dict, policy: str = "sc-matchppo"):
        return Rollout(self, pack, policy)


class Rollout:
    """Replay committed actions to reconstruct policy memory without serializing private tensors."""

    def __init__(self, engine: ResearchEngine, pack: dict, policy: str):
        self.np = engine.np
        self.pack = pack
        self.policy = policy
        plant = engine.plant_type(1, seed=1, config=pack["config"])
        plant.line_regime = pack["base_bank"]["init_reg"].copy()
        plant.has_sensor = pack["mask0"].copy()
        plant._emit_sensors(u_sens_unit=pack["base_bank"]["u_sens"][:, 0])
        self.plant = plant
        self.act = (
            engine.make_sc(
                engine.agent, use_local_bayes_belief=engine.use_local_belief
            )[0]
            if policy == "sc-matchppo"
            else engine.make_baseline(pack["config"])
        )
        self.steps: list[dict] = []
        self.jobs: dict[int, dict] = {}
        self.incidents: dict[int, str] = {}
        self.stopped_lines = self.np.zeros(plant.L, dtype=bool)

    def replay(self, actions: list[list[int]]) -> None:
        for action in actions:
            self.recommend()
            self.apply(self.np.asarray([action], dtype=self.np.int32))

    def recommend(self):
        plan = self.act(self.plant, self.plant.observe(), self.plant.hour)
        self.validate(plan, proposed=True)
        return plan

    def validate(self, plan, *, proposed=False):
        validation = self.plant._validate_batched_plan(plan)
        if validation.sum_violations:
            reasons = {
                name: count for name, count in validation.breakdown.items() if count
            }
            if proposed:
                raise RuntimeError("SC-MatchPPO policy produced an invalid assignment")
            raise RuntimeErrorResponse(
                422, "INVALID_ASSIGNMENTS", {"violations": reasons}
            )

    def override(self, pairs: list[Pair]):
        workers = {pair.technicianId for pair in pairs}
        machines = {pair.machineId for pair in pairs}
        violations = {}
        if len(workers) != len(pairs):
            violations["duplicate_technician"] = len(pairs) - len(workers)
        if len(machines) != len(pairs):
            violations["duplicate_machine"] = len(pairs) - len(machines)
        if violations:
            raise RuntimeErrorResponse(
                422, "INVALID_ASSIGNMENTS", {"violations": violations}
            )
        plan = self.np.full((1, self.plant.W), -1, dtype=self.np.int32)
        for pair in pairs:
            plan[0, int(pair.technicianId[1:]) - 1] = int(pair.machineId[1:]) - 1
        self.validate(plan)
        return plan

    def assignment(self, worker: int, machine: int, durations) -> dict:
        return {
            "technicianId": f"T{worker + 1}",
            "machineId": f"M{machine + 1}",
            "kind": "CM" if self.plant.stage[0, machine] == 3 else "PM",
            "durationHours": int(durations[0, worker, machine]),
        }

    def assignments(self, plan, durations=None) -> list[dict]:
        if durations is None:
            durations = self.plant.feasible_mask()[3]
        return [
            self.assignment(worker, int(machine), durations)
            for worker, machine in enumerate(plan[0])
            if machine >= 0
        ]

    def options(self) -> list[dict]:
        plant = self.plant
        feasible, _, _, durations = plant.feasible_mask()
        choices = []
        for worker in range(plant.W):
            for machine in range(plant.N):
                allowed = bool(feasible[0, worker, machine])
                reasons = []
                if not allowed:
                    plan = self.np.full((1, plant.W), -1, dtype=self.np.int32)
                    plan[0, worker] = machine
                    result = plant._validate_batched_plan(plan)
                    reasons = [
                        code for code, count in result.breakdown.items() if count
                    ]
                choices.append(
                    {
                        **self.assignment(worker, machine, durations),
                        "allowed": allowed,
                        "reasons": reasons,
                    }
                )
        return choices

    def observation(self) -> dict:
        plant = self.plant
        obs = plant.observe()
        lines = [
            {
                "id": f"L{index + 1}",
                "unavailableMachines": count,
                "shutdown": count >= plant.cfg.line_shutdown_threshold,
            }
            for index, count in enumerate(obs["line_down"][0].tolist())
        ]
        machines = []
        for index in range(plant.N):
            sensed = obs["has_sensor"][0, index]
            status = "OPERATING"
            if obs["in_serv"][0, index]:
                status = "IN_SERVICE"
            elif obs["is_cm"][0, index]:
                status = "FAILED"
            machines.append(
                {
                    "id": f"M{index + 1}",
                    "lineId": f"L{int(plant.line_of[index]) + 1}",
                    "position": int(plant.pos_in_line[index]) + 1,
                    "ageHours": int(obs["age"][0, index]),
                    "status": status,
                    "incidentId": self.incidents.get(index),
                    "sensorStatus": (
                        "AVAILABLE"
                        if sensed
                        else "DROPOUT"
                        if self.pack["mask0"][0, index]
                        else "NOT_INSTRUMENTED"
                    ),
                    "sensor": obs["sensor"][0, index].tolist() if sensed else None,
                }
            )
        return {
            "hour": plant.hour,
            "complete": plant.hour == HORIZON,
            "remainingShiftHours": int(obs["rem_shift"][0]),
            "machines": machines,
            "lines": lines,
            "activeJobs": list(self.jobs.values()),
            "technicians": [
                {"id": f"T{index + 1}", "onDuty": bool(on_duty), "busyHours": int(busy)}
                for index, (on_duty, busy) in enumerate(
                    zip(obs["on_duty"][0], obs["w_busy"][0], strict=True)
                )
            ],
            "metrics": metrics_window([step["metrics"] for step in self.steps]),
        }

    def job_event(self, job: dict, action: str, hour: int) -> dict:
        machine = int(job["machineId"][1:]) - 1
        type_ = f"{job['kind']}_{action}"
        return {
            "id": f"{type_}:{job['id']}",
            "type": type_,
            "hour": hour,
            "machineId": job["machineId"],
            "technicianId": job["technicianId"],
            "jobId": job["id"],
            "incidentId": job["incidentId"],
            "lineId": f"L{int(self.plant.line_of[machine]) + 1}",
        }

    def apply(self, plan) -> dict:
        plant = self.plant
        t = plant.hour
        self.validate(plan)
        assignments = self.assignments(plan)
        events = []
        for assignment in assignments:
            machine = int(assignment["machineId"][1:]) - 1
            job = {
                **assignment,
                "id": f"job:{t}:{assignment['machineId']}",
                "startHour": t,
                "endHour": t + assignment["durationHours"],
                "incidentId": self.incidents.get(machine),
            }
            self.jobs[machine] = job
            events.append(self.job_event(job, "STARTED", t))

        tape = self.pack["base_bank"]
        dropout = t + 1 == self.pack["dropout_hour"]
        info = plant.step(
            plan,
            u_deg=tape["u_deg"][:, t],
            u_reg=tape["u_reg"][:, t],
            u_sens_unit=tape["u_sens"][:, min(t + 1, HORIZON - 1)],
            next_has_sensor=self.pack["mask_drop"] if dropout else None,
        )
        if info["validation"].sum_violations:
            raise RuntimeError("SC-MatchPPO validator disagreed with the simulator")

        stopped = info["line_shutdown_mask"][0]
        for line in self.np.flatnonzero(stopped != self.stopped_lines):
            type_ = "LINE_STOPPED" if stopped[line] else "LINE_RESUMED"
            line_id = f"L{line + 1}"
            events.append(
                {
                    "id": f"{type_}:{t}:{line_id}",
                    "type": type_,
                    "hour": t,
                    "lineId": line_id,
                }
            )
        self.stopped_lines = stopped.copy()

        for machine, job in list(self.jobs.items()):
            if job["endHour"] == t + 1:
                events.append(self.job_event(job, "COMPLETED", t + 1))
                del self.jobs[machine]
                self.incidents.pop(machine, None)
        for machine in self.np.flatnonzero(info["new_failures"][0]):
            machine_id = f"M{machine + 1}"
            incident_id = f"failure:{t + 1}:{machine_id}"
            self.incidents[int(machine)] = incident_id
            events.append(
                {
                    "id": incident_id,
                    "type": "MACHINE_FAILED",
                    "hour": t + 1,
                    "machineId": machine_id,
                    "incidentId": incident_id,
                    "lineId": f"L{int(plant.line_of[machine]) + 1}",
                }
            )
        if dropout:
            for index in self.np.flatnonzero(
                self.pack["mask0"][0] & ~plant.has_sensor[0]
            ):
                events.append(
                    {
                        "id": f"sensor-lost:{t + 1}:M{index + 1}",
                        "type": "SENSOR_LOST",
                        "hour": t + 1,
                        "machineId": f"M{index + 1}",
                        "lineId": f"L{int(plant.line_of[index]) + 1}",
                    }
                )
        result = {
            "hour": t,
            "assignments": assignments,
            "events": events,
            "metrics": {
                "hours": 1,
                "pmStarts": int(info["pm_starts"][0]),
                "cmStarts": int(info["cm_starts"][0]),
                "lineShutdownHours": int(info["line_shutdown_hours"][0]),
                "machineDowntimeHours": plant.N - int(info["up"][0].sum()),
                "availability": float(info["up"][0].sum()) / plant.N,
                "costs": {
                    name: float(info[field][0]) for name, field in COST_FIELDS.items()
                },
            },
        }
        self.steps.append(result)
        return result
