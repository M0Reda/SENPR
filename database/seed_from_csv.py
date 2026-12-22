#!/usr/bin/env python
"""
seed_from_csv.py -- load the EduBot dataset into PostgreSQL (idempotent)
========================================================================
Runs once as the `db-seed` compose service, AFTER Postgres created the schema
(database/schema_postgres.sql) and BEFORE the backend starts. If `users`
already has rows, it does nothing -- real data is never overwritten.

Only operational tables are loaded. Advising_QA / EduBot_Training are model
training data and are NOT copied into the portal database.
"""

from __future__ import annotations

import csv
import os
import sys
from datetime import date
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("DATASET_DIR", ROOT / "EduBot_Dataset_v1.2"))
DSN = os.environ["EDUBOT_DATABASE_URL"]
sys.path.insert(0, str(DATA / "scripts"))
from edubot_context import CURRENT_TERM, NEXT_TERMS, term_key  # noqa: E402

SEASON = {"First Semester": "Fall", "Second Semester": "Spring", "Summer Semester": "Summer"}
CODE = {"First Semester": "FALL", "Second Semester": "SPRING", "Summer Semester": "SUMMER"}
LABEL = {"Fall": "First Semester", "Spring": "Second Semester", "Summer": "Summer Semester"}


def rows(name: str) -> list[dict[str, str]]:
    with open(DATA / name, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def nul(v: str | None):
    return None if v is None or v == "" else v


def copy(cur, table: str, cols: list[str], data) -> int:
    n = 0
    with cur.copy(f"COPY {table} ({', '.join(cols)}) FROM STDIN") as cp:
        for r in data:
            cp.write_row(r)
            n += 1
    print(f"  {table}: {n} rows")
    return n


def semester_row(label: str) -> tuple:
    kind, years = label.split(" / ")
    y1 = int(years[:4])
    if kind == "First Semester":      # PLACEHOLDER calendar
        d = [date(y1, 8, 15), date(y1, 9, 10), date(y1, 9, 17), date(y1, 12, 1), date(y1, 12, 20)]
    elif kind == "Second Semester":
        d = [date(y1 + 1, 1, 10), date(y1 + 1, 2, 5), date(y1 + 1, 2, 12), date(y1 + 1, 5, 1), date(y1 + 1, 5, 25)]
    else:
        d = [date(y1 + 1, 6, 20), date(y1 + 1, 7, 5), date(y1 + 1, 7, 12), date(y1 + 1, 8, 10), date(y1 + 1, 8, 25)]
    return (label, f"{CODE[kind]}-{years}", years, SEASON[kind], term_key(label), label == CURRENT_TERM, *d)


def main() -> None:
    with psycopg.connect(DSN, autocommit=True) as pg_ddl:
        pg_ddl.execute("ALTER TYPE ticket_status_type ADD VALUE IF NOT EXISTS 'Declined';")
        pg_ddl.execute("ALTER TABLE advising_tickets ADD COLUMN IF NOT EXISTS decision_note TEXT;")

    with psycopg.connect(DSN) as pg, pg.cursor() as cur:
        if cur.execute("SELECT COUNT(*) FROM users").fetchone()[0] > 0:
            print("seed: users already populated -> nothing to do.")
            return
        print("seed: loading EduBot dataset into PostgreSQL ...")

        users = rows("Users.csv")
        copy(cur, "users", ["user_id", "role", "first_name", "last_name", "personal_email", "university_email",
                            "is_email_activated"],
             [(u["user_id"], "Professor" if u["role"] == "Instructor" else u["role"],
               u["first_name"], u["last_name"], u["personal_email"], u["university_email"],
               u["is_email_activated"].upper() == "TRUE") for u in users])

        offerings = rows("Course_Offerings.csv")
        off_label = {o["offering_id"]: f"{LABEL[o['semester_term']]} / {o['academic_year']}" for o in offerings}
        trs = rows("Student_Transcripts.csv")
        labels = sorted({*off_label.values(), *(t["semester_taken"] for t in trs), CURRENT_TERM, *NEXT_TERMS},
                        key=term_key)
        copy(cur, "academic_semesters",
             ["semester_id", "semester_code", "academic_year", "term_season", "term_order", "is_current",
              "registration_start_date", "registration_end_date", "drop_add_deadline", "withdrawal_deadline",
              "final_exams_start_date"], [semester_row(l) for l in labels])

        copy(cur, "advisors", ["advisor_id", "department", "office_room"],
             [(a["advisor_id"], a["department"], a["office_room"]) for a in rows("Advisors.csv")])

        copy(cur, "students",
             ["student_id", "major", "current_semester_level", "total_credits_completed", "gpa", "standing_status",
              "enrollment_phase", "advisor_id", "consecutive_probation_warnings"],
             [(s["student_id"], s["major"], int(s["current_semester_level"]), int(s["total_credits_completed"]),
               nul(s["gpa"]), s["standing_status"], s["enrollment_phase"], s["advisor_id"],
               int(s.get("consecutive_probation_warnings") or 0)) for s in rows("Students.csv")])

        copy(cur, "courses",
             ["course_code", "course_title", "credit_hours", "course_type", "recommended_term", "catalog_order"],
             [(c["course_code"], c["course_title"], int(c["credit_hours"]), c["course_type"], c["recommended_term"], i)
              for i, c in enumerate(rows("Courses.csv"))])

        copy(cur, "course_prerequisites", ["prereq_id", "course_code", "prereq_course_code"],
             [(p["prereq_id"], p["course_code"], p["prereq_course_code"]) for p in rows("Course_Prerequisites.csv")])

        copy(cur, "course_offerings", ["offering_id", "course_code", "semester_id", "professor_id", "instructor_id"],
             [(o["offering_id"], o["course_code"], off_label[o["offering_id"]], o["professor_id"], o["instructor_id"])
              for o in offerings])

        if (DATA / "Class_Schedules.csv").exists():
            copy(cur, "class_schedules",
                 ["schedule_id", "offering_id", "session_type", "day_of_week", "start_time", "end_time",
                  "building", "room_number"],
                 [(int(s["schedule_id"]), s["offering_id"], s["session_type"], s["day_of_week"],
                   s["start_time"], s["end_time"], s["building"], s["room_number"])
                  for s in rows("Class_Schedules.csv")])
            cur.execute(
                "SELECT setval(pg_get_serial_sequence('class_schedules', 'schedule_id'), "
                "COALESCE((SELECT MAX(schedule_id) FROM class_schedules), 1));"
            )

        copy(cur, "course_enrollments",
             ["enrollment_id", "offering_id", "student_id", "seventh_week_score", "twelfth_week_score",
              "prefinal_score", "final_exam_score", "total_score", "instructor_feedback"],
             [(e["enrollment_id"], e["offering_id"], e["student_id"], nul(e["seventh_week_score"]),
               nul(e["twelfth_week_score"]), nul(e["prefinal_score"]), nul(e["final_exam_score"]),
               nul(e["total_score"]), e["instructor_feedback"] or "None") for e in rows("Course_Enrollments.csv")])

        copy(cur, "student_transcripts",
             ["transcript_id", "student_id", "course_code", "semester_taken", "grade", "points", "status"],
             [(t["transcript_id"], t["student_id"], t["course_code"], t["semester_taken"], t["grade"], t["points"],
               t["status"]) for t in trs])

        if (DATA / "Student_Holds.csv").exists():
            copy(cur, "student_holds",
                 ["hold_id", "student_id", "hold_type", "reason", "blocks_registration", "is_active",
                  "created_at", "resolved_at"],
                 [(int(h["hold_id"]), h["student_id"], h["hold_type"], h["reason"],
                   h["blocks_registration"].upper() == "TRUE", h["is_active"].upper() == "TRUE",
                   h["created_at"], nul(h.get("resolved_at")))
                  for h in rows("Student_Holds.csv")])
            cur.execute(
                "SELECT setval(pg_get_serial_sequence('student_holds', 'hold_id'), "
                "COALESCE((SELECT MAX(hold_id) FROM student_holds), 1));"
            )

        if (DATA / "Advising_Tickets.csv").exists():
            cur.execute("ALTER TABLE advising_tickets ADD COLUMN IF NOT EXISTS decision_note TEXT;")
            copy(cur, "advising_tickets",
                 ["ticket_id", "student_id", "intent_category", "status", "priority", "assigned_to",
                  "academic_term", "academic_week", "created_at", "decision_note"],
                 [(t["ticket_id"], t["student_id"], t["intent_category"], t["status"], t["priority"],
                   t["assigned_to"], t["academic_term"], int(t["academic_week"]), t["created_at"],
                   nul(t.get("decision_note")))
                  for t in rows("Advising_Tickets.csv")])

        if (DATA / "Advising_Messages.csv").exists():
            copy(cur, "advising_messages",
                 ["ticket_id", "turn_no", "role", "message_text", "sent_at"],
                 [(m["ticket_id"], int(m["turn_no"]), m["role"], m["message_text"], m["sent_at"])
                  for m in rows("Advising_Messages.csv")])

    print("seed: done (commit).")


if __name__ == "__main__":
    main()
