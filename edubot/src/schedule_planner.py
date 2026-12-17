"""
schedule_planner.py -- deterministic schedule proposals + risk assessment
=========================================================================
Distinguishes already-passed courses, currently registered (in-progress) courses,
and unregistered courses still needed for the current semester / degree plan.

Scores ticket risk (`LOW`, `MEDIUM`, `HIGH`) based on:
  1. Student is half-load in a regular semester (effective credits <= 9)
  2. Course offering capacity is full (enrolled >= max_capacity)
  3. Student is late credit-hour wise (credits_completed < expected for regular terms attended)
"""

from __future__ import annotations

from typing import Any

from edubot_context import CURRENT_TERM, N_ELECTIVES, TOTAL_CREDITS, level_of

LEVELS = ["LOW", "MEDIUM", "HIGH"]
MIN_LOAD = 9


def _label(db, offering: dict) -> str:
    return db.off_label(offering)


def offering_counts(db, term: str) -> dict[str, tuple[int, int]]:
    """Return {course_code: (enrolled_count, max_capacity)} for offerings in `term`."""
    if hasattr(db, "offering_enrollment_counts"):
        return db.offering_enrollment_counts(term)
    term_oids: dict[str, tuple[str, int]] = {
        oid: (o["course_code"], int(o.get("max_capacity") or 50))
        for oid, o in db.offerings.items()
        if _label(db, o) == term
    }
    counts: dict[str, int] = {}
    for enr_list in db.enr.values():
        for e in enr_list:
            oid = e["offering_id"]
            if oid in term_oids:
                counts[oid] = counts.get(oid, 0) + 1
    out: dict[str, tuple[int, int]] = {}
    for oid, (code, cap) in term_oids.items():
        prev_e, prev_cap = out.get(code, (0, cap))
        out[code] = (prev_e + counts.get(oid, 0), max(prev_cap, cap))
    return out


def validate(db, rec: dict, term: str, codes: list[str]) -> list[dict[str, str]]:
    """Return a list of issues: {level: ERROR|WARN, code, msg}. Any ERROR makes the schedule invalid."""
    issues: list[dict[str, str]] = []
    internal = rec["_internal"]
    passed, cur = internal["passed"], internal["current_codes"]
    cap = rec["registration_rules_now"]["max_credit_hours_fall_spring"]
    existing_term_cr = rec["registration_rules_now"]["registered_this_term"] if term == CURRENT_TERM else 0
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
        if c in cur and term == CURRENT_TERM:
            issues.append({"level": "ERROR", "code": c, "msg": f"{c} is already registered (in progress) this term."})
        elif c in cur:
            issues.append({"level": "ERROR", "code": c, "msg": f"{c} is already in progress this term."})
        for p in db.prereq.get(c, []):
            if p in passed:
                continue
            if p in cur and term != CURRENT_TERM:
                issues.append({"level": "WARN", "code": c,
                               "msg": f"{c} needs {p}, which is in progress (valid only if it is passed)."})
            else:
                issues.append({"level": "ERROR", "code": c, "msg": f"{c} prerequisite {p} not met."})

    effective_total = existing_total(existing_term_cr, total)
    if not summer and effective_total > cap:
        issues.append({"level": "ERROR", "code": "", "msg": f"{effective_total} credits exceeds the {cap}-credit cap."})
    if not summer and effective_total > 18:
        issues.append({"level": "WARN", "code": "", "msg": f"Overload: {effective_total} credits (>18)."})
    if summer and len(codes) > 3:
        issues.append({"level": "ERROR", "code": "", "msg": "Summer allows at most 3 courses (2 normally)."})

    if hasattr(db, "active_holds"):                       # PostgreSQL mode: registration holds
        for h in db.active_holds(rec["student"]["student_id"]):
            issues.append({"level": "ERROR", "code": "",
                           "msg": f"Registration blocked by {h['hold_type']} hold: {h['reason']}"})

    term_counts = offering_counts(db, term)
    if not term_counts:
        issues.append({"level": "WARN", "code": "", "msg": f"No offerings published yet for {term}; availability unverified."})
    else:
        for c in codes:
            if c not in db.courses:
                continue
            if c not in term_counts:
                issues.append({"level": "WARN", "code": c, "msg": f"{c} has no published offering in {term}."})
            else:
                enrolled, max_cap = term_counts[c]
                if enrolled >= max_cap:
                    issues.append({"level": "WARN", "code": c,
                                   "msg": f"Course capacity is full for {c} ({enrolled}/{max_cap} enrolled)."})
    return issues


def existing_total(existing_term_cr: int, proposed_total: int) -> int:
    return existing_term_cr + proposed_total


def assess(db, rec: dict, term: str, codes: list[str], total: int, issues: list[dict[str, str]],
           plan_complete: bool) -> tuple[str, str, list[str]]:
    """
    Return (danger_level, priority, reasons) using LOW / MEDIUM / HIGH risk.
    Core risk factors:
      1. Half-load (regular term effective credits <= 9)
      2. Course capacity full (offering enrolled >= max_capacity)
      3. Late credit-hour wise (credits_completed < expected pace for regular semesters attended)
    """
    s = rec["student"]
    reasons: list[str] = []
    summer = term.startswith("Summer")
    existing_cr = rec["registration_rules_now"]["registered_this_term"] if term == CURRENT_TERM else 0
    effective_credits = existing_cr + total

    has_error = any(i["level"] == "ERROR" for i in issues)
    on_prob = bool(rec["_internal"]["on_prob"])

    # Factor 1: Half-load in regular term (<= 9 credits)
    is_halfload = not summer and 0 < effective_credits <= MIN_LOAD
    if is_halfload:
        reasons.append(f"Half-load schedule ({effective_credits} credits <= {MIN_LOAD} minimum full-time load).")

    # Factor 2: Course capacity full
    term_counts = offering_counts(db, term)
    full_courses = [
        (c, *term_counts[c])
        for c in codes
        if c in term_counts and term_counts[c][0] >= term_counts[c][1]
    ]
    if full_courses:
        detail = ", ".join(f"{c} ({e}/{m})" for c, e, m in full_courses)
        reasons.append(f"Course capacity is full: {detail}.")

    # Factor 3: Student is late credit-hour wise
    reg_sems = sum(1 for h in rec.get("semester_history", []) if not h["term"].startswith("Summer"))
    expected_credits = min(TOTAL_CREDITS, reg_sems * 18)
    credits_completed = int(s["credits_completed"])
    is_late_credits = reg_sems > 0 and credits_completed < expected_credits
    if is_late_credits:
        reasons.append(
            f"Student is late credit-hour wise ({credits_completed}/{expected_credits} credits completed "
            f"after {reg_sems} regular semesters)."
        )

    # Secondary academic/validation signals
    if has_error:
        reasons.append("Schedule has validation errors requiring advisor resolution.")
    if on_prob:
        reasons.append("Student is on academic probation (12-credit cap).")
    if rec["repeats"]["outstanding_failed_courses"]:
        reasons.append("Outstanding failed courses: " + ", ".join(rec["repeats"]["outstanding_failed_courses"]))
    if not summer and effective_credits > 18:
        reasons.append(f"Overload request ({effective_credits} credits).")
    warns = [i for i in issues if i["level"] == "WARN"]
    if any("in progress" in i["msg"] for i in warns):
        reasons.append("Depends on current-semester courses being passed.")
    if any("no published offering" in i["msg"] or "No offerings published" in i["msg"] for i in warns):
        reasons.append("Course availability for target term not yet published.")
    if (s["consecutive_probation_warnings"] or 0) >= 2:
        reasons.append("2+ consecutive probation warnings: change-of-major risk.")
    if plan_complete:
        reasons.append("Completes remaining degree requirements once passed.")
    if not reasons:
        reasons.append("On-pace full load with available course capacity.")

    risk_hits = int(is_halfload) + int(bool(full_courses)) + int(is_late_credits)
    if has_error or risk_hits >= 2 or (s["consecutive_probation_warnings"] or 0) >= 2 or (on_prob and risk_hits >= 1):
        level = 2  # HIGH
    elif risk_hits == 1 or on_prob or effective_credits > 18 or any(warns):
        level = 1  # MEDIUM
    else:
        level = 0  # LOW

    priority = "P1" if level == 2 else "P2" if level == 1 else "P3"
    return LEVELS[level], priority, reasons


def _pick_current_semester_courses(db, rec: dict, requested_codes: list[str] | None = None) -> list[str]:
    """
    Choose eligible, NOT-YET-REGISTERED courses needed for the current semester (`CURRENT_TERM`).
    Never includes already-passed or currently enrolled (`current_codes`) courses.
    """
    internal = rec["_internal"]
    passed = internal["passed"]
    cur = internal["current_codes"]
    already = passed | cur
    cap = rec["registration_rules_now"]["max_credit_hours_fall_spring"]
    reg_now = rec["registration_rules_now"]["registered_this_term"]
    avail_cr = max(0, cap - reg_now)
    if avail_cr <= 0 and not (
        "IM400CC" not in already and len(rec["remaining"]["required_courses_not_taken"]) == 1
        and "IM400CC" in rec["remaining"]["required_courses_not_taken"][0]
    ):
        return []

    term_counts = offering_counts(db, CURRENT_TERM)
    picked: list[str] = []
    added_cr = 0

    def _eligible(code: str) -> bool:
        if code not in db.courses or code in already or code in picked:
            return False
        if not all(p in passed for p in db.prereq.get(code, [])):
            return False
        if term_counts and code not in term_counts:
            return False
        return added_cr + db.cr(code) <= avail_cr

    # Explicit requested courses first (skipping already-passed / already-registered)
    if requested_codes:
        for c in requested_codes:
            if _eligible(c):
                picked.append(c)
                added_cr += db.cr(c)
        return picked

    # Failed courses not already being retaken this term get highest priority
    for c in rec["repeats"]["outstanding_failed_courses"]:
        if _eligible(c):
            picked.append(c)
            added_cr += db.cr(c)

    # Required curriculum courses whose prereqs are ALREADY passed
    lvl = level_of(rec["student"]["credits_completed"])
    for c in db.plan_order:
        if c == "IM400CC" or (c == "CC501" and lvl < 8):
            continue
        if _eligible(c):
            picked.append(c)
            added_cr += db.cr(c)

    # Eligible electives if still needed
    el_need = int(rec["remaining"]["electives_still_needed"])
    if lvl >= 6 and el_need > 0:
        n_el = 0
        for e in db.electives:
            if n_el >= el_need:
                break
            if _eligible(e):
                picked.append(e)
                added_cr += db.cr(e)
                n_el += 1

    # Practical Training IM400CC if it is the sole remaining degree course
    if "IM400CC" in db.courses and _eligible("IM400CC"):
        unscheduled_req = [
            c for c in db.plan_order
            if c != "IM400CC" and c not in already and c not in picked
        ]
        if not unscheduled_req and el_need == 0:
            picked.append("IM400CC")

    return picked


def propose(db, rec: dict, sid: str, requested_codes: list[str] | None = None) -> dict[str, Any]:
    """
    Build a schedule proposal for unregistered courses needed this semester (preferred)
    or the next semester if current term cannot accept new eligible courses.
    """
    already_registered = [
        {"code": c["code"], "title": c["title"], "credit_hours": c["credit_hours"]}
        for c in rec["current_courses"]
    ]
    passed = rec["_internal"]["passed"]
    cur = rec["_internal"]["current_codes"]

    # If the user specifically requested courses that are all already passed/registered, explain clearly
    if requested_codes:
        valid_unreg = [c for c in requested_codes if c in db.courses and c not in passed and c not in cur]
        if not valid_unreg:
            skipped_cur = [c for c in requested_codes if c in cur]
            skipped_pass = [c for c in requested_codes if c in passed]
            return {
                "status": "no_courses_needed",
                "term": CURRENT_TERM,
                "already_registered_this_term": already_registered,
                "already_passed_requested": skipped_pass,
                "already_registered_requested": skipped_cur,
                "not_registered_needed": [],
                "note": (
                    "Those requested courses are already registered (in progress this term, not completed yet) "
                    "or already passed. Do not re-add them or invent extra sample courses."
                ),
            }

    cur_picks = _pick_current_semester_courses(db, rec, requested_codes=requested_codes)
    if cur_picks:
        term = CURRENT_TERM
        codes = cur_picks
        rem_req_after = [
            c for c in db.plan_order
            if c not in passed and c not in cur and c not in set(codes)
        ]
        el_after = max(0, int(rec["remaining"]["electives_still_needed"]) - sum(
            1 for c in codes if db.courses.get(c, {}).get("course_type") == "Elective"
        ))
        plan_complete = (len(rem_req_after) == 0 and el_after == 0)
    else:
        plan = rec["graduation_plan_projection"]
        terms = plan.get("terms") or []
        if not terms:
            return {
                "status": "no_courses_needed",
                "term": CURRENT_TERM,
                "already_registered_this_term": already_registered,
                "not_registered_needed": [],
                "note": (
                    "All remaining degree requirements are already covered by your currently registered "
                    "(in-progress) courses this term. No unregistered courses remain to add."
                ),
            }
        t = terms[0]
        term = t["term"]
        codes = [c.split()[0] for c in t["courses"]]
        plan_complete = len(terms) == 1 and plan.get("expected_graduation_term") == term

    total = sum(db.cr(c) for c in codes if c in db.courses)
    issues = validate(db, rec, term, codes)
    danger, priority, reasons = assess(db, rec, term, codes, total, issues, plan_complete)
    invalid = any(i["level"] == "ERROR" for i in issues)
    return {
        "status": "invalid" if invalid else "ok",
        "student_id": sid,
        "advisor_id": rec["advisor"]["advisor_id"],
        "term": term,
        "already_registered_this_term": already_registered,
        "courses": [{"code": c, "title": db.title(c), "credit_hours": db.cr(c)} for c in codes if c in db.courses],
        "credit_hours": total,
        "danger_level": danger,
        "priority": priority,
        "reasons": reasons,
        "issues": issues,
    }
