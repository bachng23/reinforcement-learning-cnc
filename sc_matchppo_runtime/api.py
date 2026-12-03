import os
from contextlib import asynccontextmanager
from hmac import compare_digest
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, Request, Security
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .engine import (
    DROPOUT_HOUR,
    HORIZON,
    NAME,
    ResearchEngine,
    RuntimeErrorResponse,
    metrics_window,
)
from .schemas import (
    Advance,
    Capabilities,
    Compare,
    Comparison,
    Proposal,
    Scenario,
    Snapshot,
    SnapshotRef,
    WhatIf,
)
from .store import SnapshotStore, fingerprint

PREFIX = "/internal/v1/sc-matchppo"
bearer = HTTPBearer(auto_error=False)


class Service:
    def __init__(self, engine: ResearchEngine, store: SnapshotStore):
        self.engine = engine
        self.store = store

    def payload(self, scenario: Scenario, actions: list[list[int]]) -> dict:
        return {
            "releaseId": self.engine.release_id,
            "scenario": scenario.model_dump(),
            "actions": actions,
        }

    def snapshot(self, ref: str, scenario: Scenario, run) -> dict:
        return {
            "releaseId": self.engine.release_id,
            "snapshotRef": ref,
            "scenario": scenario,
            "observation": run.observation(),
            "lastHour": run.steps[-1] if run.steps else None,
        }

    def create(self, scenario: Scenario) -> dict:
        run = self.engine.run(self.engine.pack(scenario))
        return self.snapshot(self.store.put(self.payload(scenario, [])), scenario, run)

    def load(self, ref: str):
        payload = self.store.get(ref)
        if payload is None:
            raise RuntimeErrorResponse(404, "SNAPSHOT_NOT_FOUND")
        if payload["releaseId"] != self.engine.release_id:
            raise RuntimeErrorResponse(409, "RELEASE_MISMATCH")
        return Scenario.model_validate(payload["scenario"]), payload["actions"]

    def restore(self, ref: str):
        scenario, actions = self.load(ref)
        run = self.engine.run(self.engine.pack(scenario))
        run.replay(actions)
        return scenario, actions, run

    def proposal_id(self, ref: str) -> str:
        return fingerprint({"operation": "proposal", "snapshotRef": ref})

    def open_proposal(
        self, actions: list, ref: str, expected: str | None = None
    ) -> str:
        if len(actions) >= HORIZON:
            raise RuntimeErrorResponse(409, "SIMULATION_COMPLETE")
        proposal = self.proposal_id(ref)
        if expected is not None and expected != proposal:
            raise RuntimeErrorResponse(409, "PROPOSAL_MISMATCH")
        return proposal

    def propose(self, ref: str) -> dict:
        _, actions, run = self.restore(ref)
        proposal = self.open_proposal(actions, ref)
        return {
            "releaseId": self.engine.release_id,
            "snapshotRef": ref,
            "proposalId": proposal,
            "hour": len(actions),
            "assignments": run.assignments(run.recommend()),
            "options": run.options(),
        }

    def advance(self, ref: str, request: Advance) -> dict:
        scenario, actions, run = self.restore(ref)
        self.open_proposal(actions, ref, request.proposalId)
        recommended = run.recommend()
        plan = (
            recommended
            if request.assignments is None
            else run.override(request.assignments)
        )
        run.apply(plan)
        next_ref = self.store.put(self.payload(scenario, [*actions, plan[0].tolist()]))
        return self.snapshot(next_ref, scenario, run)

    def lane(self, run, start: int, end: int) -> dict:
        for _ in range(run.plant.hour, end):
            run.apply(run.recommend())
        steps = run.steps[start:]
        return {
            "policy": run.policy,
            "steps": steps,
            "observation": run.observation(),
            "windowMetrics": metrics_window([step["metrics"] for step in steps]),
        }

    def compare(self, ref: str, hours: int) -> dict:
        scenario, _ = self.load(ref)
        pack = self.engine.pack(scenario)
        return {
            "releaseId": self.engine.release_id,
            "scenario": scenario,
            "startHour": 0,
            "endHour": hours,
            "primary": self.lane(self.engine.run(pack), 0, hours),
            "baseline": self.lane(self.engine.run(pack, "dynamic-priority"), 0, hours),
        }

    def what_if(self, ref: str, request: WhatIf) -> dict:
        scenario, actions = self.load(ref)
        self.open_proposal(actions, ref, request.proposalId)
        start, end = len(actions), min(len(actions) + request.hours, HORIZON)
        pack = self.engine.pack(scenario)
        primary, alternative = self.engine.run(pack), self.engine.run(pack)
        primary.replay(actions)
        alternative.replay(actions)
        primary.apply(primary.recommend())
        alternative.recommend()
        alternative.apply(alternative.override(request.assignments))
        return {
            "releaseId": self.engine.release_id,
            "scenario": scenario,
            "startHour": start,
            "endHour": end,
            "primary": self.lane(primary, start, end),
            "baseline": self.lane(alternative, start, end),
        }


@asynccontextmanager
async def lifespan(app: FastAPI):
    token = os.environ.get("SC_MATCHPPO_SERVICE_TOKEN", "")
    if not token.isascii() or len(token) < 32 or any(char.isspace() for char in token):
        raise ValueError(
            "SC_MATCHPPO_SERVICE_TOKEN must be an ASCII token of at least 32 characters"
        )
    engine = ResearchEngine(
        Path(os.environ["SC_MATCHPPO_RESEARCH_DIR"]),
        Path(os.environ["SC_MATCHPPO_CHECKPOINT"]),
        os.environ["SC_MATCHPPO_CHECKPOINT_SHA256"].lower(),
    )
    app.state.service = Service(
        engine, SnapshotStore(Path(os.environ["SC_MATCHPPO_DB"]))
    )
    app.state.token = token
    yield


def authorized(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Security(bearer)],
) -> Service:
    if credentials is None or not compare_digest(
        credentials.credentials.encode(), request.app.state.token.encode()
    ):
        raise RuntimeErrorResponse(401, "UNAUTHORIZED")
    return request.app.state.service


Authorized = Annotated[Service, Depends(authorized)]
app = FastAPI(
    title=f"{NAME} Runtime",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)


@app.exception_handler(RuntimeErrorResponse)
async def command_error(_request: Request, exc: RuntimeErrorResponse):
    headers = {"WWW-Authenticate": "Bearer"} if exc.status == 401 else None
    return JSONResponse(
        {"error": {"code": exc.code, **exc.details}},
        status_code=exc.status,
        headers=headers,
    )


@app.exception_handler(RequestValidationError)
async def request_error(_request: Request, exc: RequestValidationError):
    issues = [
        {"field": ".".join(map(str, error["loc"])), "code": error["type"]}
        for error in exc.errors()
    ]
    return JSONResponse(
        {"error": {"code": "INVALID_REQUEST", "issues": issues}}, status_code=422
    )


@app.get("/health")
def health():
    return {"status": "ok", "name": NAME}


@app.get(f"{PREFIX}/capabilities", response_model=Capabilities)
def capabilities(service: Authorized):
    return {
        "name": NAME,
        "releaseId": service.engine.release_id,
        "stepSeconds": 3600,
        "hours": HORIZON,
        "policies": ["sc-matchppo", "dynamic-priority"],
        "presets": [
            {"id": "stable-50", "initialCoverage": 0.5, "dropoutHour": None},
            {
                "id": "dropout-50",
                "initialCoverage": 0.5,
                "dropoutHour": DROPOUT_HOUR,
                "dropoutCoverage": 1 / 6,
            },
        ],
    }


@app.post(f"{PREFIX}/snapshots", response_model=Snapshot, status_code=201)
def create(scenario: Scenario, service: Authorized):
    return service.create(scenario)


@app.get(f"{PREFIX}/snapshots/{{ref}}", response_model=Snapshot)
def read(ref: SnapshotRef, service: Authorized):
    scenario, _, run = service.restore(ref)
    return service.snapshot(ref, scenario, run)


@app.get(f"{PREFIX}/snapshots/{{ref}}/proposal", response_model=Proposal)
def propose(ref: SnapshotRef, service: Authorized):
    return service.propose(ref)


@app.post(f"{PREFIX}/snapshots/{{ref}}/advance", response_model=Snapshot)
def advance(ref: SnapshotRef, body: Advance, service: Authorized):
    return service.advance(ref, body)


@app.post(f"{PREFIX}/snapshots/{{ref}}/compare", response_model=Comparison)
def compare(ref: SnapshotRef, body: Compare, service: Authorized):
    return service.compare(ref, body.hours)


@app.post(f"{PREFIX}/snapshots/{{ref}}/what-if", response_model=Comparison)
def what_if(ref: SnapshotRef, body: WhatIf, service: Authorized):
    return service.what_if(ref, body)
