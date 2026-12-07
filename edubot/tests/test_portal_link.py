"""Portal link tests: JWT verification + PgEduBotDB parity with the CSV EduBotDB.
Run: cd edubot && pytest tests/test_portal_link.py -v

Note: SQL strings are exercised against a CSV-backed fake, not a live Postgres
(no database in the unit-test environment); the lazy-loading + mapping logic is.
"""
import csv
import json
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str((ROOT / "../EduBot_Dataset_v1.2/scripts").resolve()))
DATA = (ROOT / "../EduBot_Dataset_v1.2").resolve()

jwt = pytest.importorskip("jwt")
pytest.importorskip("psycopg")

SECRET = "unit-test-secret-unit-test-secret-1234567890"


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", SECRET)
    monkeypatch.setenv("JWT_ISSUER", "CourseManagementApi")
    monkeypatch.setenv("JWT_AUDIENCE", "CourseManagementApiClients")


def _token(sub="201003491", role="Student", secret=SECRET, exp=3600, iss="CourseManagementApi",
           aud="CourseManagementApiClients"):
    return jwt.encode({"sub": sub, "role": role, "iss": iss, "aud": aud, "exp": int(time.time()) + exp},
                      secret, algorithm="HS256")


def test_valid_token():
    from auth_jwt import verify
    assert verify(_token()) == {"id": "201003491", "role": "Student"}


@pytest.mark.parametrize("bad", [
    lambda: _token(secret="x" * 40),         # forged signature
    lambda: _token(exp=-10),                 # expired
    lambda: _token(iss="evil"),              # wrong issuer
    lambda: _token(aud="other"),             # wrong audience
    lambda: "not.a.jwt",
    lambda: None,
])
def test_invalid_tokens_rejected(bad):
    from auth_jwt import verify
    assert verify(bad()) is None


def test_alg_none_rejected():
    from auth_jwt import verify
    import base64
    b = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()
    forged = f"{b({'alg': 'none', 'typ': 'JWT'})}.{b({'sub': '201003491', 'role': 'Advisor', 'exp': int(time.time()) + 99})}."
    assert verify(forged) is None


# ── PgEduBotDB parity ────────────────────────────────────────────────────
def _rd(name):
    return list(csv.DictReader(open(DATA / name, encoding="utf-8")))


class FakePg:
    """CSV-backed stand-in for psycopg: dispatches on the table in the SQL text."""

    def __init__(self):
        self.t = {n: _rd(n + ".csv") for n in ("Users", "Advisors", "Students", "Courses", "Course_Prerequisites",
                                                "Course_Offerings", "Course_Enrollments", "Student_Transcripts")}
        self.queries = 0

    def q(self, sql, args=()):
        self.queries += 1
        w = args[0] if args else None
        if "FROM users WHERE" in sql:
            return [r for r in self.t["Users"] if r["user_id"] == w]
        if "FROM advisors WHERE" in sql:
            return [r for r in self.t["Advisors"] if r["advisor_id"] == w]
        if "FROM students WHERE" in sql:
            return [r for r in self.t["Students"] if r["student_id"] == w]
        if "FROM student_transcripts WHERE" in sql:
            return [r for r in self.t["Student_Transcripts"] if r["student_id"] == w]
        if "FROM course_enrollments WHERE" in sql:
            return [r for r in self.t["Course_Enrollments"] if r["student_id"] == w]
        if "FROM courses" in sql:
            return self.t["Courses"]
        if "FROM course_prerequisites" in sql:
            return self.t["Course_Prerequisites"]
        if "FROM course_offerings" in sql:
            return self.t["Course_Offerings"]
        raise AssertionError(sql)


@pytest.fixture(scope="module")
def dbs():
    from edubot_context import EduBotDB
    from pg_db import PgEduBotDB
    fake = FakePg()
    pg = PgEduBotDB("unused")
    pg._q = fake.q
    return EduBotDB(str(DATA)), pg, fake


@pytest.mark.parametrize("sid", ["201003491", "201003465", "212001749"])
def test_record_identical_to_csv(dbs, sid):
    csv_db, pg, _ = dbs
    dump = lambda r: json.dumps(csv_db.public(r), sort_keys=True, default=str)
    assert dump(pg.record(sid)) == dump(csv_db.record(sid))


def test_unknown_student_and_lazy_membership(dbs):
    _, pg, fake = dbs
    assert "000000000" not in pg.students
    assert "201003491" in pg.students
    before = fake.queries
    pg.record("201003491")
    # only that student's rows + (cached) catalogue: nothing like a full-table scan per question
    assert fake.queries - before < 40


def test_new_student_visible_without_restart(dbs):
    """A student inserted after startup is found on the next lookup (TTL cache, negative results too)."""
    import pg_db
    _, pg, fake = dbs
    new = dict(fake.t["Students"][0], student_id="999999999")
    assert "999999999" not in pg.students
    fake.t["Students"].append(new)
    try:
        time.sleep(pg_db.STUDENT_TTL + 0.1)
        assert "999999999" in pg.students
    finally:
        fake.t["Students"].remove(new)


def test_catalog_properties(dbs):
    csv_db, pg, _ = dbs
    assert pg.plan_order == csv_db.plan_order
    assert pg.electives == csv_db.electives
    assert pg.prereq == csv_db.prereq
    assert {k for k in pg.offerings} == {k for k in csv_db.offerings}
