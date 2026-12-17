"""
advisor_tickets.py -- schedule tickets + advisor approval
=========================================================
Bot creates a PENDING ticket in PostgreSQL (`schedule_tickets` when
EDUBOT_DATABASE_URL is set, or SQLite for local unit tests); the portal
backend (`TicketsController`) + Advisor frontend handle review & approval.
"""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Protocol

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB = Path(os.environ.get("EDUBOT_DATA_DIR", ROOT / "data")) / "tickets.db"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id TEXT NOT NULL, advisor_id TEXT NOT NULL, term TEXT NOT NULL,
  courses_json TEXT NOT NULL, credit_hours INTEGER NOT NULL,
  priority TEXT NOT NULL, danger_level TEXT NOT NULL, reasons_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TEXT NOT NULL, decided_at TEXT, decided_by TEXT, decision_note TEXT
);
CREATE TABLE IF NOT EXISTS approved_registrations (
  student_id TEXT NOT NULL, term TEXT NOT NULL, course_code TEXT NOT NULL,
  offering_id TEXT, ticket_id INTEGER NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (student_id, term, course_code)
);
"""
_PG_SCHEMA = """
CREATE TABLE IF NOT EXISTS schedule_tickets (
  id SERIAL PRIMARY KEY,
  student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  advisor_id VARCHAR(20) NOT NULL REFERENCES advisors(advisor_id) ON DELETE RESTRICT,
  term VARCHAR(40) NOT NULL,
  courses_json JSONB NOT NULL,
  credit_hours INT NOT NULL,
  priority VARCHAR(10) NOT NULL,
  danger_level VARCHAR(20) NOT NULL,
  reasons_json JSONB NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TIMESTAMP WITH TIME ZONE,
  decided_by VARCHAR(20),
  decision_note TEXT NOT NULL DEFAULT ''
);
"""
_DANGER_RANK = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}


class RegistrationWriter(Protocol):
    def write(self, conn: sqlite3.Connection, ticket: dict, offering_ids: dict[str, str | None]) -> None: ...


class LocalRegistrationWriter:
    """Writes into approved_registrations inside the caller's transaction."""

    def write(self, conn, ticket, offering_ids):
        now = _now()
        for c in ticket["courses"]:
            conn.execute(
                "INSERT OR IGNORE INTO approved_registrations VALUES (?,?,?,?,?,?)",
                (ticket["student_id"], ticket["term"], c["code"], offering_ids.get(c["code"]), ticket["id"], now),
            )


class PgTicketStore:
    """Writes PENDING schedule tickets directly to the portal's PostgreSQL `schedule_tickets` table."""

    def __init__(self, dsn: str) -> None:
        self.dsn = dsn

    def _connect(self):
        import psycopg
        from psycopg.rows import dict_row
        return psycopg.connect(self.dsn, row_factory=dict_row, connect_timeout=5)

    def create(self, prop: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as pg:
            pg.execute(_PG_SCHEMA)
            pg.execute(
                "UPDATE schedule_tickets SET status='SUPERSEDED' "
                "WHERE student_id=%s AND term=%s AND status='PENDING'",
                (prop["student_id"], prop["term"]),
            )
            row = pg.execute(
                "INSERT INTO schedule_tickets "
                "(student_id, advisor_id, term, courses_json, credit_hours, priority, danger_level, reasons_json) "
                "VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s::jsonb) "
                "RETURNING id, student_id, advisor_id, term, courses_json, credit_hours, priority, "
                "danger_level, reasons_json, status, created_at",
                (
                    prop["student_id"], prop["advisor_id"], prop["term"],
                    json.dumps(prop["courses"]), prop["credit_hours"],
                    prop["priority"], prop["danger_level"], json.dumps(prop["reasons"]),
                ),
            ).fetchone()
            return {
                "id": row["id"],
                "student_id": row["student_id"],
                "advisor_id": row["advisor_id"],
                "term": row["term"],
                "courses": row["courses_json"],
                "credit_hours": row["credit_hours"],
                "priority": row["priority"],
                "danger_level": row["danger_level"],
                "reasons": row["reasons_json"],
                "status": row["status"],
                "created_at": str(row["created_at"]),
            }


def default_store():
    """Return PostgreSQL ticket store when connected to the portal DB, else local SQLite store."""
    dsn = os.environ.get("EDUBOT_DATABASE_URL", "")
    return PgTicketStore(dsn) if dsn else TicketStore()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _row(r: sqlite3.Row | None) -> dict[str, Any] | None:
    if r is None:
        return None
    d = dict(r)
    d["courses"] = json.loads(d.pop("courses_json"))
    d["reasons"] = json.loads(d.pop("reasons_json"))
    return d


class TicketStore:
    def __init__(self, path: Path | str = DEFAULT_DB, writer: RegistrationWriter | None = None) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.writer = writer or LocalRegistrationWriter()
        with self._conn() as c:
            c.executescript(_SCHEMA)

    def _conn(self) -> sqlite3.Connection:
        c = sqlite3.connect(self.path, timeout=15)
        c.row_factory = sqlite3.Row
        return c

    # ── create ────────────────────────────────────────────────────────────
    def create(self, prop: dict[str, Any]) -> dict[str, Any]:
        """Create a PENDING ticket; a newer proposal supersedes an older pending one (same student+term)."""
        with self._conn() as c:
            c.execute(
                "UPDATE tickets SET status='SUPERSEDED' WHERE student_id=? AND term=? AND status='PENDING'",
                (prop["student_id"], prop["term"]),
            )
            cur = c.execute(
                "INSERT INTO tickets (student_id,advisor_id,term,courses_json,credit_hours,priority,danger_level,"
                "reasons_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                (prop["student_id"], prop["advisor_id"], prop["term"], json.dumps(prop["courses"]),
                 prop["credit_hours"], prop["priority"], prop["danger_level"], json.dumps(prop["reasons"]), _now()),
            )
            return self.get(cur.lastrowid, _conn=c)

    # ── read ──────────────────────────────────────────────────────────────
    def get(self, ticket_id: int, _conn: sqlite3.Connection | None = None) -> dict[str, Any] | None:
        c = _conn or self._conn()
        return _row(c.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone())

    def list_for_advisor(self, advisor_id: str, status: str | None = "PENDING") -> list[dict[str, Any]]:
        q, a = "SELECT * FROM tickets WHERE advisor_id=?", [advisor_id]
        if status:
            q += " AND status=?"
            a.append(status)
        rows = [_row(r) for r in self._conn().execute(q, a).fetchall()]
        rows.sort(key=lambda t: (t["priority"], _DANGER_RANK.get(t["danger_level"], 9), t["created_at"]))
        return rows

    def student_tickets(self, student_id: str) -> list[dict[str, Any]]:
        rows = self._conn().execute("SELECT * FROM tickets WHERE student_id=? ORDER BY id DESC", (student_id,)).fetchall()
        return [_row(r) for r in rows]

    # ── decide ────────────────────────────────────────────────────────────
    def approve(self, ticket_id: int, advisor_id: str,
                revalidate: Callable[[dict], list[dict[str, str]]],
                offering_lookup: Callable[[str, str], str | None],
                note: str = "") -> dict[str, Any]:
        """Approve + apply. `revalidate(ticket)` re-checks against live data; any ERROR blocks the approval."""
        with self._conn() as c:
            c.execute("BEGIN IMMEDIATE")
            t = self.get(ticket_id, _conn=c)
            self._authorise(t, advisor_id)
            if t["status"] != "PENDING":
                raise ValueError(f"Ticket {ticket_id} is {t['status']}, not PENDING.")
            errors = [i for i in revalidate(t) if i["level"] == "ERROR"]
            if errors:
                raise ValueError("Cannot approve, data changed: " + "; ".join(e["msg"] for e in errors))
            offering_ids = {x["code"]: offering_lookup(x["code"], t["term"]) for x in t["courses"]}
            self.writer.write(c, t, offering_ids)
            c.execute("UPDATE tickets SET status='APPROVED',decided_at=?,decided_by=?,decision_note=? WHERE id=?",
                      (_now(), advisor_id, note, ticket_id))
            return self.get(ticket_id, _conn=c)

    def reject(self, ticket_id: int, advisor_id: str, note: str = "") -> dict[str, Any]:
        with self._conn() as c:
            c.execute("BEGIN IMMEDIATE")
            t = self.get(ticket_id, _conn=c)
            self._authorise(t, advisor_id)
            if t["status"] != "PENDING":
                raise ValueError(f"Ticket {ticket_id} is {t['status']}, not PENDING.")
            c.execute("UPDATE tickets SET status='REJECTED',decided_at=?,decided_by=?,decision_note=? WHERE id=?",
                      (_now(), advisor_id, note, ticket_id))
            return self.get(ticket_id, _conn=c)

    @staticmethod
    def _authorise(t: dict | None, advisor_id: str) -> None:
        if t is None:
            raise ValueError("Ticket not found.")
        if t["advisor_id"] != str(advisor_id):
            raise PermissionError("Only the student's assigned advisor can decide this ticket.")
