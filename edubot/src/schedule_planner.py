"""
schedule_planner.py -- deterministic schedule proposals + risk assessment
=========================================================================
The LLM never decides which courses a student gets. This module builds the
proposal from the registrar rules (EduBotDB record), validates it, and scores
a danger level / priority so the human advisor knows what needs attention.

    prop = propose(db, rec, sid)          # -> dict (status "ok" | "no_courses_needed")
    issues = validate(db, rec, term, codes)   # re-run at approval time
"""

from __future__ import annotations

from typing import Any

LEVELS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]
MIN_LOAD = 9


def _label(db, offering: dict) -> str:
    return db.off_label(offering)


def validate(db, rec: dict, term: str, codes: list[str]) -> list[dict[str, str]]:
    """Return a list of issues: {level: ERROR|WARN, code, msg}. Any ERROR makes the schedule invalid."""
    issues: list[dict[str, str]] = []
    internal = rec["_internal"]
    passed, cur = internal["passed"], internal["current_codes"]
    cap = rec["registration_rules_now"]["max_credit_hours_fall_spring"]
    summer = term.startswith("Summer")

    if len(set(codes)) != len(codes):
        issues.append({"level": "ERROR", "code": "", "msg": "Duplicate course in schedule."})

    total = 0
    for c in dict.fromkeys(codes):
        if c not in db.courses:
            issues.append({"level": "ERROR", "code": c, "msg": f"{c} is not in the catalogue."})
            continue
        total += db.cr(c)
        if c in passed:
            issues.append({"level": "ERROR", "code": c, "msg": f"{c} is already passed."})
        if c in cur:
            issues.append({"level": "ERROR", "code": c, "msg": f"{c} is already in progress this term."})
        for p in db.prereq.get(c, []):
            if p in passed:
                continue
            if p in cur:
                issues.append({"level": "WARN", "code": c,
                               "msg": f"{c} needs {p}, which is in progress (valid only if it is passed)."})
            else:
                issues.append({"level": "ERROR", "code": c, "msg": f"{c} prerequisite {p} not met."})

    if not summer and total > cap:
        issues.append({"level": "ERROR", "code": "", "msg": f"{total} credits exceeds the {cap}-credit cap."})
    if not summer and total > 18:
        issues.append({"level": "WARN", "code": "", "msg": f"Overload: {total} credits (>18)."})
    if summer and len(codes) > 3:
        issues.append({"level": "ERROR", "code": "", "msg": "Summer allows at most 3 courses (2 normally)."})

    if hasattr(db, "active_holds"):                       # PostgreSQL mode: registration holds
        for h in db.active_holds(rec["student"]["student_id"]):
            issues.append({"level": "ERROR", "code": "",
                           "msg": f"Registration blocked by {h['hold_type']} hold: {h['reason']}"})

    term_offerings = {o["course_code"] for o in db.offerings.values() if _label(db, o) == term}
    if not term_offerings:
        issues.append({"level": "WARN", "code": "", "msg": f"No offerings published yet for {term}; availability unverified."})
    else:
        for c in codes:
            if c in db.courses and c not in term_offerings:
                issues.append({"level": "WARN", "code": c, "msg": f"{c} has no published offering in {term}."})
    return issues


def assess(rec: dict, term: str, codes: list[str], total: int, issues: list[dict[str, str]],
           plan_complete: bool) -> tuple[str, str, list[str]]:
    """Return (danger_level, priority, reasons). Priority P1 = most urgent."""
    s = rec["student"]
    reasons: list[str] = []
    level = 0
    if any(i["level"] == "ERROR" for i in issues):
        level = 3
        reasons.append("Schedule failed validation.")
    if rec["_internal"]["on_prob"]:
        level = max(level, 2)
        reasons.append("Student is on academic probation (12-credit cap).")
    if rec["repeats"]["outstanding_failed_courses"]:
        level = max(level, 1)
        reasons.append("Outstanding failed courses: " + ", ".join(rec["repeats"]["outstanding_failed_courses"]))
    if total > 18:
        level = max(level, 1)
        reasons.append(f"Overload request ({total} credits).")
    warns = [i for i in issues if i["level"] == "WARN"]
    if any("in progress" in i["msg"] for i in warns):
        level = max(level, 1)
        reasons.append("Depends on current courses being passed.")
    if any("offering" in i["msg"] for i in warns):
        level = max(level, 1)
        reasons.append("Course availability not verified.")
    if (s["consecutive_probation_warnings"] or 0) >= 2:
        level = 3
        reasons.append("2+ consecutive probation warnings: change-of-major risk.")
    if plan_complete:
        reasons.append("Final term: completes the degree plan (graduation depends on it).")
    if not reasons:
        reasons.append("Standard plan-based schedule, no risk factors.")

    urgent = plan_complete or level >= 2
    priority = "P1" if (urgent and level >= 2) else "P2" if (urgent or level == 1) else "P3"
    return LEVELS[level], priority, reasons


def propose(db, rec: dict, sid: str) -> dict[str, Any]:
    """Build the next-term schedule from the registrar's greedy plan and assess it."""
    plan = rec["graduation_plan_projection"]
    terms = plan.get("terms") or []
    if not terms:
        return {"status": "no_courses_needed",
                "note": "No further courses to schedule; the degree plan is complete once current courses are passed."}
    t = terms[0]
    term = t["term"]
    codes = [c.split()[0] for c in t["courses"]]
    total = sum(db.cr(c) for c in codes if c in db.courses)
    issues = validate(db, rec, term, codes)
    plan_complete = len(terms) == 1 and plan.get("expected_graduation_term") == term
    danger, priority, reasons = assess(rec, term, codes, total, issues, plan_complete)
    invalid = any(i["level"] == "ERROR" for i in issues)
    return {
        "status": "invalid" if invalid else "ok",
        "student_id": sid,
        "advisor_id": rec["advisor"]["advisor_id"],
        "term": term,
        "courses": [{"code": c, "title": db.title(c), "credit_hours": db.cr(c)} for c in codes if c in db.courses],
        "credit_hours": total,
        "danger_level": danger,
        "priority": priority,
        "reasons": reasons,
        "issues": issues,
    }
