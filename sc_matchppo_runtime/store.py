import hashlib
import json
import sqlite3
from contextlib import closing
from pathlib import Path


def fingerprint(value) -> str:
    return hashlib.sha256(canonical_json(value).encode()).hexdigest()


def canonical_json(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


class SnapshotStore:
    """Persist immutable inputs and action history in runtime-owned storage."""

    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db, db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute(
                "CREATE TABLE IF NOT EXISTS snapshots (ref TEXT PRIMARY KEY, payload TEXT NOT NULL)"
            )

    def connect(self):
        return sqlite3.connect(self.path, timeout=10)

    def put(self, payload: dict) -> str:
        ref = fingerprint(payload)
        with closing(self.connect()) as db, db:
            db.execute(
                "INSERT OR IGNORE INTO snapshots (ref, payload) VALUES (?, ?)",
                (ref, canonical_json(payload)),
            )
        return ref

    def get(self, ref: str) -> dict | None:
        with closing(self.connect()) as db:
            row = db.execute(
                "SELECT payload FROM snapshots WHERE ref = ?", (ref,)
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row[0])
        if fingerprint(payload) != ref:
            raise RuntimeError("Snapshot storage has inconsistent data")
        return payload
