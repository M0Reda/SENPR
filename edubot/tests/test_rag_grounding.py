"""RAG retrieval, live-DB grounding, and concise prompt formatting tests."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str((ROOT / "../EduBot_Dataset_v1.2/scripts").resolve()))


def test_gpa_tool_disambiguates_credits_and_formats_decimal():
    import bot
    from tools import StudentTools

    db = bot._get_db("201003465")
    t = StudentTools(db, "201003465")
    g = t.calculate_gpa()
    assert g["cumulative_gpa"] == "2.1"
    assert "/" not in g["cumulative_gpa"]
    assert "cumulative_credit_hours" not in g
    assert g["credits_counted_in_gpa"] == 180
    assert g["credits_completed"] == 174


def test_system_message_concise_second_person_and_no_arithmetic_bloat():
    import bot
    from tools import StudentTools

    db = bot._get_db("201003465")
    t = StudentTools(db, "201003465")
    msg = t.build_system_message(strip_email=True, include_sections={"student", "semester_history"})
    assert "You are Pixie" in msg
    assert "second person" in msg
    assert "Show your arithmetic when you give a number" not in msg
    assert "gpa_counted_credits" in msg
    assert "cumulative_credit_hours" not in msg


def test_extract_relevant_policy_targets_gpa_instead_of_exam_weights():
    from bot import _extract_relevant_policy

    sample = (
        "INTENT: GPA Calculation Methodology\n\n"
        "REGULATIONS:\n"
        "- Assessment out of 100: 7th-week 30, 12th-week 20, pre-final 10, final exam 40.\n"
        "- Letter grades: A+ >=97, A >=93.\n"
        "- Semester GPA = points achieved / credit hours taken that semester. GPAs are rounded half-up to 1 decimal.\n"
        "- Standing: Excellent 3.7-4.0, Very Good 3.3-3.6, Good 2.7-3.2, Pass 2.0-2.6, below 2.0 = Academic Probation.\n\n"
        "EXAMPLE ADVISOR RESPONSES FOR THIS INTENT:\n"
        "• Another student's GPA is 3.8."
    )
    cleaned = _extract_relevant_policy(sample, "What is my GPA?", "GPA Status")
    assert "Semester GPA =" in cleaned
    assert "Standing:" in cleaned
    assert "Assessment out of 100:" not in cleaned
    assert "3.8" not in cleaned


def test_rag_course_card_connects_to_live_db_lookup():
    from bot import EduBot, _is_course_query

    assert not _is_course_query("What is my GPA?", "GPA Status")
    assert _is_course_query("did I take the intro to ai course?", "Course Status")

    b = EduBot("201003465")
    route = b._route("What is my GPA?")
    assert route.intent == "GPA Status"

    facts = b._baseline_facts(
        "did I take intro to quantum computing?",
        ranked_docs=[{
            "source": "course_cards",
            "score": 0.45,
            "meta": {"course_code": "CC511"},
            "document": "Course: CC511 — Introduction to Artificial Intelligence",
        }],
        intent="Course Status",
    )
    assert "CC511" in facts.get("mentioned_courses", {})
    assert facts["mentioned_courses"]["CC511"]["already_passed"] is True
    assert facts["mentioned_courses"]["CC511"]["latest_transcript_attempt"]["grade"] == "C+"


def test_intro_to_ai_resolves_directly_to_cc511():
    import bot
    from tools import StudentTools

    db = bot._get_db("201003465")
    t = StudentTools(db, "201003465")
    assert "CC511" in t.find_courses_in_message("did I take the intro to ai course?")


def test_graduation_status_and_schedule_never_claim_all_electives_done_while_in_progress():
    from bot import EduBot

    b = EduBot("201003465")
    g = b._tools.graduation_status()
    assert g["electives_already_passed"] == 4
    assert g["electives_already_registered_in_progress"] == ["CC510", "CC514"]
    assert g["electives_remaining_to_pass"] == 2
    assert g["extra_unregistered_electives_needed"] == 0
    assert not any("All 6 electives are done" in n for n in g["notes"])

    step, _, _ = b._prepare_turn("create my schedule to graduate")
    sr = step["tool_results"]["schedule_request"]
    assert sr["status"] == "NO_UNREGISTERED_COURSES_NEEDED"
    assert "4 of 6 electives already passed" in sr["electives_breakdown"]
    assert "2 elective(s) currently registered in progress" in sr["electives_breakdown"]


def test_current_marks_includes_all_courses_with_correct_scales():
    from bot import EduBot

    b = EduBot("201003465")
    step, _, _ = b._prepare_turn("Current marks")
    tr = step["tool_results"]
    assert tr["current_courses_count"] == 2
    summary_text = "\n".join(tr["courses_summary"])
    assert "CC510" in summary_text and "17.5/30" in summary_text and "11/20" in summary_text
    assert "CC514" in summary_text and "16.5/30" in summary_text and "14.5/20" in summary_text
