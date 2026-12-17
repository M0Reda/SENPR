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
    assert _is_schedule_request("create my timetable")
    assert _is_schedule_request("create the best one for me", [
        {"role": "user", "content": "create my timetable"},
        {"role": "assistant", "content": "Please clarify."},
    ])
    assert not _is_schedule_request("create the best one for me")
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


def test_graduation_plan_and_register_intent_detection():
    assert _is_schedule_request("create a graduation plan for me")
    assert _is_schedule_request("register my courses for this semester")
    assert _is_schedule_request("make me a schedule with these courses", [
        {"role": "assistant", "content": "You need to pass CC510 and CC514 in progress."},
    ])
    assert not _is_schedule_request("what is my graduation plan")


def test_in_progress_not_readded_and_this_term_scheduled(db):
    # Student 201003465 already has CC510 + CC514 registered this term (6/6 remaining cr)
    rec_done = db.record("201003465")
    prop_done = propose(db, rec_done, "201003465", requested_codes=["CC510", "CC514"])
    assert prop_done["status"] == "no_courses_needed"
    assert {c["code"] for c in prop_done["already_registered_this_term"]} == {"CC510", "CC514"}

    # Student 202003433 has 18/21 cr registered and still needs CC412 (eligible this semester)
    rec_cur = db.record("202003433")
    prop_cur = propose(db, rec_cur, "202003433")
    assert prop_cur["status"] == "ok"
    assert prop_cur["term"] == "First Semester / 2026-2027"
    assert [c["code"] for c in prop_cur["courses"]] == ["CC412"]
    assert prop_cur["danger_level"] in ("LOW", "MEDIUM", "HIGH")


def test_risk_scoring_halfload_full_capacity_and_late_credits(db):
    from edubot_context import CURRENT_TERM
    from schedule_planner import assess, offering_counts

    # Synthetic on-pace student with full capacity vs empty capacity -> LOW/MEDIUM/HIGH behavior
    counts = offering_counts(db, CURRENT_TERM)
    open_courses = [c for c, (enr, cap) in counts.items() if enr < cap][:4]
    open_course = open_courses[0]
    full_course = next(c for c, (enr, cap) in counts.items() if enr >= cap and db.cr(c) == 3)

    on_pace_rec = {
        "student": {"student_id": "X1", "credits_completed": 18, "consecutive_probation_warnings": 0},
        "registration_rules_now": {"registered_this_term": 0, "max_credit_hours_fall_spring": 18},
        "repeats": {"outstanding_failed_courses": []},
        "semester_history": [{"term": "Second Semester / 2025-2026"}],
        "_internal": {"on_prob": False},
    }
    low_lvl, low_pri, _ = assess(db, on_pace_rec, CURRENT_TERM, open_courses, 12, [], False)
    assert (low_lvl, low_pri) == ("LOW", "P3")

    # 1 risk factor: half-load (3 cr <= 9) on an open course -> MEDIUM
    med_lvl, med_pri, med_reasons = assess(db, on_pace_rec, CURRENT_TERM, [open_course], 3, [], False)
    assert (med_lvl, med_pri) == ("MEDIUM", "P2")
    assert any("Half-load" in r for r in med_reasons)

    # 2+ risk factors: full capacity + half-load (+ late credits) -> HIGH
    late_rec = dict(on_pace_rec, student={"student_id": "X2", "credits_completed": 6, "consecutive_probation_warnings": 0})
    high_lvl, high_pri, high_reasons = assess(db, late_rec, CURRENT_TERM, [full_course], 3, [], False)
    assert (high_lvl, high_pri) == ("HIGH", "P1")
    assert any("capacity is full" in r for r in high_reasons)
    assert any("late credit-hour wise" in r for r in high_reasons)
    assert any("Half-load" in r for r in high_reasons)
