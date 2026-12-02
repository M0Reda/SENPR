"""Schedule proposal + advisor ticket tests. Run: cd edubot && pytest tests/test_schedule.py -v"""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str((ROOT / "../EduBot_Dataset_v1.2/scripts").resolve()))

from advisor_tickets import TicketStore  # noqa: E402
from bot import _get_db, _is_schedule_request  # noqa: E402
from schedule_planner import propose, validate  # noqa: E402


@pytest.fixture(scope="module")
def db():
    return _get_db()


@pytest.fixture(scope="module")
def proposal(db):
    for sid in db.students:
        p = propose(db, db.record(sid), sid)
        if p["status"] == "ok":
            return p
    pytest.skip("no student with a next-term plan")


@pytest.fixture()
def store(tmp_path):
    return TicketStore(tmp_path / "t.db")


def test_intent_detection():
    assert _is_schedule_request("create a schedule for me for next term")
    assert _is_schedule_request("can you plan my courses for next semester")
    assert not _is_schedule_request("what is my gpa")
    assert not _is_schedule_request("what are the prerequisites of data structure")


def test_proposal_is_valid_and_scored(proposal):
    assert proposal["danger_level"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
    assert proposal["priority"] in ("P1", "P2", "P3")
    assert not any(i["level"] == "ERROR" for i in proposal["issues"])


def test_approve_flow_and_idempotence(store, proposal, db):
    t = store.create(proposal)
    assert t["status"] == "PENDING"
    live = lambda tk: validate(db, db.record(tk["student_id"]), tk["term"], [c["code"] for c in tk["courses"]])
    off = lambda code, term: None
    done = store.approve(t["id"], proposal["advisor_id"], live, off)
    assert done["status"] == "APPROVED"
    n = store._conn().execute("SELECT COUNT(*) FROM approved_registrations").fetchone()[0]
    assert n == len(proposal["courses"])
    with pytest.raises(ValueError):                       # cannot approve twice
        store.approve(t["id"], proposal["advisor_id"], live, off)


def test_wrong_advisor_denied(store, proposal, db):
    t = store.create(proposal)
    with pytest.raises(PermissionError):
        store.approve(t["id"], "SOMEONE_ELSE", lambda tk: [], lambda c, tm: None)
    with pytest.raises(PermissionError):
        store.reject(t["id"], "SOMEONE_ELSE")


def test_stale_ticket_blocked_on_approval(store, proposal):
    t = store.create(proposal)
    bad = lambda tk: [{"level": "ERROR", "code": "", "msg": "data changed"}]
    with pytest.raises(ValueError):
        store.approve(t["id"], proposal["advisor_id"], bad, lambda c, tm: None)
    assert store.get(t["id"])["status"] == "PENDING"      # untouched, nothing registered
    assert store._conn().execute("SELECT COUNT(*) FROM approved_registrations").fetchone()[0] == 0


def test_new_proposal_supersedes_pending(store, proposal):
    a = store.create(proposal)
    b = store.create(proposal)
    assert store.get(a["id"])["status"] == "SUPERSEDED"
    assert store.get(b["id"])["status"] == "PENDING"
