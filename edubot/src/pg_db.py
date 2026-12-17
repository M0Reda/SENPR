"""
pg_db.py -- PostgreSQL-backed drop-in for EduBotDB
==================================================
Same attributes/methods as edubot_context.EduBotDB (so record(), GPA, standing,
plans, prerequisites and schedule validation work unchanged) but reads the live
portal database instead of CSVs.

* Per-student data (students, users, transcripts, enrolments) is fetched lazily,
  ONE student at a time, with a short TTL -> a student added after startup works
  immediately and the whole database is never loaded to answer a question.
* The small catalogue (courses, prerequisites, offerings) is cached for CATALOG_TTL s.
"""

from __future__ import annotations

import time
from typing import Any, Callable

import psycopg
from psycopg.rows import dict_row

from edubot_context import EduBotDB

CATALOG_TTL = 60.0
STUDENT_TTL = 2.0      # short: grades/enrolments must never be stale within a conversation
USER_TTL = 60.0


class _Lazy:
    """Dict-like view that queries on demand. fetch(key) -> value or None (missing)."""

    def __init__(self, fetch: Callable[[str], Any], ttl: float) -> None:
        self._fetch, self._ttl, self._cache = fetch, ttl, {}

    def _load(self, key: Any) -> Any:
        key = str(key)
        hit = self._cache.get(key)
        now = time.monotonic()
        if hit and now - hit[0] < self._ttl:
            return hit[1]
        val = self._fetch(key)
        self._cache[key] = (now, val)
        if len(self._cache) > 5000:                      # bound memory
            self._cache.clear()
        return val

    def __getitem__(self, key: Any) -> Any:
        val = self._load(key)
        if val is None:
            raise KeyError(key)
        return val

    def get(self, key: Any, default: Any = None) -> Any:
        val = self._load(key)
        return default if val is None else val

    def __contains__(self, key: Any) -> bool:
        return self._load(key) is not None


class PgEduBotDB(EduBotDB):
    def __init__(self, dsn: str) -> None:          # intentionally does not call super().__init__
        self._dsn = dsn
        self._cat: tuple[float, dict] | None = None
        self.users = _Lazy(self._user, USER_TTL)
        self.advisors = _Lazy(self._advisor, USER_TTL)
        self.students = _Lazy(self._student, STUDENT_TTL)
        self.trs = _Lazy(self._transcripts, STUDENT_TTL)
        self.enr = _Lazy(self._enrollments, STUDENT_TTL)

    # ── low-level ─────────────────────────────────────────────────────────
    def _q(self, sql: str, args: tuple = ()) -> list[dict[str, Any]]:
        with psycopg.connect(self._dsn, row_factory=dict_row, autocommit=True, connect_timeout=5) as c:
            return c.execute(sql, args).fetchall()

    # ── per-student lookups (values are strings, exactly like csv.DictReader rows) ──
    def _user(self, uid: str):
        r = self._q("SELECT user_id, role::text AS role, first_name, last_name, personal_email, university_email, "
                    "CASE WHEN is_email_activated THEN 'TRUE' ELSE 'FALSE' END AS is_email_activated "
                    "FROM users WHERE user_id=%s", (uid,))
        return r[0] if r else None

    def _advisor(self, aid: str):
        r = self._q("SELECT advisor_id, department, office_room FROM advisors WHERE advisor_id=%s", (aid,))
        return r[0] if r else None

    def _student(self, sid: str):
        r = self._q("SELECT student_id, major, current_semester_level::text AS current_semester_level, "
                    "total_credits_completed::text AS total_credits_completed, COALESCE(gpa::text,'') AS gpa, "
                    "standing_status, enrollment_phase, advisor_id FROM students WHERE student_id=%s", (sid,))
        return r[0] if r else None

    def _transcripts(self, sid: str):
        return self._q("SELECT transcript_id, student_id, course_code, semester_taken, grade::text AS grade, "
                       "points::text AS points, status::text AS status FROM student_transcripts "
                       "WHERE student_id=%s", (sid,))

    def _enrollments(self, sid: str):
        return self._q(
            "SELECT enrollment_id, offering_id, student_id, "
            "COALESCE(seventh_week_score::text,'') AS seventh_week_score, "
            "COALESCE(twelfth_week_score::text,'') AS twelfth_week_score, "
            "COALESCE(prefinal_score::text,'') AS prefinal_score, "
            "COALESCE(final_exam_score::text,'') AS final_exam_score, "
            "COALESCE(total_score::text,'') AS total_score, "
            "COALESCE(instructor_feedback,'None') AS instructor_feedback "
            "FROM course_enrollments WHERE student_id=%s", (sid,))

    def active_holds(self, sid: str) -> list[dict[str, Any]]:
        """Active holds that block registration (financial, administrative ...)."""
        return self._q("SELECT hold_type::text AS hold_type, reason FROM student_holds "
                       "WHERE student_id=%s AND is_active AND blocks_registration", (sid,))

    def offering_enrollment_counts(self, term: str) -> dict[str, tuple[int, int]]:
        """Return {course_code: (enrolled_count, max_capacity)} live for `term`."""
        rows = self._q(
            "SELECT o.course_code, COALESCE(o.max_capacity, 50) AS max_capacity, "
            "COUNT(e.enrollment_id) AS enrolled "
            "FROM course_offerings o "
            "LEFT JOIN course_enrollments e ON e.offering_id = o.offering_id "
            "WHERE o.semester_id = %s "
            "GROUP BY o.course_code, o.max_capacity",
            (term,),
        )
        out: dict[str, tuple[int, int]] = {}
        for r in rows:
            code = r["course_code"]
            prev_e, prev_cap = out.get(code, (0, int(r["max_capacity"])))
            out[code] = (prev_e + int(r["enrolled"]), max(prev_cap, int(r["max_capacity"])))
        return out

    # ── catalogue (small, cached) ─────────────────────────────────────────
    def _catalog(self) -> dict:
        if self._cat and time.monotonic() - self._cat[0] < CATALOG_TTL:
            return self._cat[1]
        courses = {}
        for i, c in enumerate(self._q("SELECT course_code, course_title, credit_hours, course_type::text AS course_type, "
                                      "recommended_term FROM courses ORDER BY catalog_order, course_code")):
            courses[c["course_code"]] = dict(c, credit_hours=int(c["credit_hours"]), catalog_order=i)
        prereq: dict[str, list[str]] = {}
        for p in self._q("SELECT course_code, prereq_course_code FROM course_prerequisites ORDER BY prereq_id"):
            prereq.setdefault(p["course_code"], []).append(p["prereq_course_code"])
        offerings = {o["offering_id"]: o for o in self._q(
            "SELECT o.offering_id, o.course_code, o.professor_id, o.instructor_id, "
            "COALESCE(o.max_capacity, 50) AS max_capacity, "
            "s.term_season::text AS semester_term, s.academic_year "
            "FROM course_offerings o JOIN academic_semesters s ON s.semester_id = o.semester_id")}
        plan_order = sorted([c for c, v in courses.items() if v["course_type"] == "Required"],
                            key=lambda c: (int(courses[c]["recommended_term"]), courses[c]["catalog_order"]))
        electives = sorted(c for c, v in courses.items() if v["course_type"] == "Elective")
        cat = dict(courses=courses, prereq=prereq, offerings=offerings, plan_order=plan_order, electives=electives)
        self._cat = (time.monotonic(), cat)
        return cat

    courses = property(lambda self: self._catalog()["courses"])
    prereq = property(lambda self: self._catalog()["prereq"])
    offerings = property(lambda self: self._catalog()["offerings"])
    plan_order = property(lambda self: self._catalog()["plan_order"])
    electives = property(lambda self: self._catalog()["electives"])
