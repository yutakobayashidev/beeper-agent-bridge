"""Accepted notifications and their delivery outcome, in SQLite.

queued -> sending -> sent | failed | unknown. A notification only returns to queued when it was
never handed to the Muse. Anything that may have reached the Muse becomes unknown and is never
resent automatically.
"""
from __future__ import annotations

import secrets
import sqlite3
import threading
import time
from dataclasses import dataclass
from pathlib import Path

RETENTION_S = 7 * 86400


@dataclass(frozen=True)
class Receipt:
    id: str
    status: str
    duplicate: bool = False


@dataclass(frozen=True)
class Pending:
    id: str
    text: str


class Store:
    def __init__(self, path: Path | str) -> None:
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._lock = threading.Lock()
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.execute(
                """CREATE TABLE IF NOT EXISTS messages (
                     id TEXT PRIMARY KEY,
                     idempotency_key TEXT UNIQUE,
                     text TEXT NOT NULL,
                     status TEXT NOT NULL,
                     created_at REAL NOT NULL,
                     settled_at REAL,
                     last_error TEXT)"""
            )
            self._db.execute("CREATE INDEX IF NOT EXISTS messages_queue ON messages(status, created_at)")
            # A send in flight when the process stopped may have reached the Muse.
            self._db.execute(
                "UPDATE messages SET status='unknown', settled_at=?, last_error='interrupted' WHERE status='sending'",
                (time.time(),),
            )

    def accept(self, text: str, idempotency_key: str | None, now: float | None = None) -> Receipt:
        now = time.time() if now is None else now
        with self._lock:
            self._db.execute("DELETE FROM messages WHERE created_at < ?", (now - RETENTION_S,))
            if idempotency_key is not None:
                row = self._db.execute(
                    "SELECT id, status FROM messages WHERE idempotency_key = ?", (idempotency_key,)
                ).fetchone()
                if row:
                    return Receipt(row[0], row[1], duplicate=True)
            receipt = "rcpt_" + secrets.token_hex(12)
            self._db.execute(
                "INSERT INTO messages (id, idempotency_key, text, status, created_at) VALUES (?, ?, ?, 'queued', ?)",
                (receipt, idempotency_key, text, now),
            )
            return Receipt(receipt, "queued")

    def get(self, receipt: str) -> Receipt | None:
        with self._lock:
            row = self._db.execute("SELECT id, status FROM messages WHERE id = ?", (receipt,)).fetchone()
        return Receipt(row[0], row[1]) if row else None

    def claim_next(self) -> Pending | None:
        """Mark the oldest queued notification as sending and return it."""
        with self._lock:
            row = self._db.execute(
                "SELECT id, text FROM messages WHERE status='queued' ORDER BY created_at LIMIT 1"
            ).fetchone()
            if not row:
                return None
            self._db.execute("UPDATE messages SET status='sending' WHERE id = ?", (row[0],))
            return Pending(row[0], row[1])

    def settle(self, receipt: str, status: str, error: str | None = None) -> None:
        if status not in ("queued", "sent", "failed", "unknown"):
            raise ValueError(status)
        with self._lock:
            self._db.execute(
                "UPDATE messages SET status=?, settled_at=?, last_error=? WHERE id = ?",
                (status, None if status == "queued" else time.time(), error, receipt),
            )
