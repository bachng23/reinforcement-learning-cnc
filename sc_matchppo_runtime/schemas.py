from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Preset = Literal["stable-50", "dropout-50"]
Policy = Literal["sc-matchppo", "dynamic-priority"]
SnapshotRef = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
Seed = Annotated[int, Field(ge=0, le=2**32 - 1, strict=True)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Scenario(Input):
    preset: Preset = "stable-50"
    seed: Seed = 991234321


class PresetInfo(BaseModel):
    id: Preset
    initialCoverage: float
    dropoutHour: int | None
    dropoutCoverage: float | None = None


class Capabilities(BaseModel):
    name: Literal["SC-MatchPPO"]
    releaseId: str
    stepSeconds: Literal[3600]
    hours: int
    policies: list[Policy]
    presets: list[PresetInfo]


class Pair(Input):
    technicianId: Annotated[str, StringConstraints(pattern=r"^T[1-3]$")]
    machineId: Annotated[str, StringConstraints(pattern=r"^M([1-9]|1[0-9]|2[0-4])$")]


class Advance(Input):
    proposalId: SnapshotRef
    assignments: Annotated[list[Pair], Field(max_length=3)] | None = None


class Compare(Input):
    hours: Annotated[int, Field(ge=1, le=96, strict=True)] = 96


class WhatIf(Input):
    proposalId: SnapshotRef
    assignments: Annotated[list[Pair], Field(max_length=3)]
    hours: Annotated[int, Field(ge=1, le=16, strict=True)] = 8


class Assignment(Pair):
    kind: Literal["PM", "CM"]
    durationHours: int


class Option(Assignment):
    allowed: bool
    reasons: list[str]


class Costs(BaseModel):
    pm: float = 0
    cm: float = 0
    machineDowntime: float = 0
    lineShutdown: float = 0
    setup: float = 0
    total: float = 0


class Metrics(BaseModel):
    hours: int = 0
    pmStarts: int = 0
    cmStarts: int = 0
    lineShutdownHours: int = 0
    machineDowntimeHours: int = 0
    availability: float | None = None
    costs: Costs = Field(default_factory=Costs)


class Job(Assignment):
    id: str
    startHour: int
    endHour: int
    incidentId: str | None = None


class Machine(BaseModel):
    id: str
    lineId: str
    position: int
    ageHours: int
    status: Literal["OPERATING", "FAILED", "IN_SERVICE"]
    sensorStatus: Literal["AVAILABLE", "NOT_INSTRUMENTED", "DROPOUT"]
    sensor: tuple[float, float] | None
    incidentId: str | None = None


class Line(BaseModel):
    id: str
    unavailableMachines: int
    shutdown: bool


class Technician(BaseModel):
    id: str
    onDuty: bool
    busyHours: int


class Observation(BaseModel):
    hour: int
    stepSeconds: Literal[3600] = 3600
    complete: bool
    remainingShiftHours: int
    machines: list[Machine]
    lines: list[Line]
    technicians: list[Technician]
    activeJobs: list[Job]
    metrics: Metrics


class Event(BaseModel):
    id: str
    hour: int
    type: Literal[
        "PM_STARTED",
        "PM_COMPLETED",
        "CM_STARTED",
        "CM_COMPLETED",
        "MACHINE_FAILED",
        "SENSOR_LOST",
        "LINE_STOPPED",
        "LINE_RESUMED",
    ]
    lineId: str | None = None
    machineId: str | None = None
    technicianId: str | None = None
    jobId: str | None = None
    incidentId: str | None = None


class HourResult(BaseModel):
    hour: int
    assignments: list[Assignment]
    events: list[Event]
    metrics: Metrics


class Snapshot(BaseModel):
    releaseId: str
    snapshotRef: SnapshotRef
    scenario: Scenario
    observation: Observation
    lastHour: HourResult | None


class Proposal(BaseModel):
    releaseId: str
    snapshotRef: SnapshotRef
    proposalId: SnapshotRef
    hour: int
    assignments: list[Assignment]
    options: list[Option]


class Lane(BaseModel):
    policy: Policy
    steps: list[HourResult]
    windowMetrics: Metrics
    observation: Observation


class Comparison(BaseModel):
    releaseId: str
    scenario: Scenario
    startHour: int
    endHour: int
    primary: Lane
    baseline: Lane
