-- ============================================================================
-- EduBot University Portal: PostgreSQL Enterprise Schema
-- Department of Computer Engineering - College of Engineering & Technology (AASTMT)
-- Snapshot: Academic Year 2026-2027 (Week 12)
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Clean existing schema if re-running
DROP TABLE IF EXISTS schedule_tickets CASCADE;
DROP TABLE IF EXISTS advising_messages CASCADE;
DROP TABLE IF EXISTS advising_tickets CASCADE;
DROP TABLE IF EXISTS audit_logs CASCADE;
DROP TABLE IF EXISTS student_holds CASCADE;
DROP TABLE IF EXISTS student_requests CASCADE;
DROP TABLE IF EXISTS student_transcripts CASCADE;
DROP TABLE IF EXISTS course_enrollments CASCADE;
DROP TABLE IF EXISTS class_schedules CASCADE;
DROP TABLE IF EXISTS course_offerings CASCADE;
DROP TABLE IF EXISTS course_prerequisites CASCADE;
DROP TABLE IF EXISTS courses CASCADE;
DROP TABLE IF EXISTS students CASCADE;
DROP TABLE IF EXISTS advisors CASCADE;
DROP TABLE IF EXISTS academic_semesters CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS regulations_knowledge_base CASCADE;

-- Drop custom types if exist
DROP TYPE IF EXISTS user_role_type CASCADE;
DROP TYPE IF EXISTS semester_season_type CASCADE;
DROP TYPE IF EXISTS course_category_type CASCADE;
DROP TYPE IF EXISTS letter_grade_type CASCADE;
DROP TYPE IF EXISTS transcript_status_type CASCADE;
DROP TYPE IF EXISTS request_status_type CASCADE;
DROP TYPE IF EXISTS hold_type_enum CASCADE;
DROP TYPE IF EXISTS ticket_priority_type CASCADE;
DROP TYPE IF EXISTS ticket_status_type CASCADE;

-- ----------------------------------------------------------------------------
-- 1. Custom ENUM Types for Domain Integrity
-- ----------------------------------------------------------------------------
CREATE TYPE user_role_type AS ENUM (
    'Admin',
    'Advisor',
    'Professor',
    'Instructor',
    'Student'
);

CREATE TYPE semester_season_type AS ENUM (
    'Fall',
    'Spring',
    'Summer'
);

CREATE TYPE course_category_type AS ENUM (
    'Required',
    'Elective'
);

CREATE TYPE letter_grade_type AS ENUM (
    'A+', 'A', 'A-',
    'B+', 'B', 'B-',
    'C+', 'C', 'C-',
    'D+', 'D',
    'F',
    'P', 'U'
);

CREATE TYPE transcript_status_type AS ENUM (
    'Passed',
    'Failed',
    'Retaken'
);

CREATE TYPE request_status_type AS ENUM (
    'Pending',
    'Under Review',
    'Approved',
    'Rejected',
    'Escalated'
);

CREATE TYPE hold_type_enum AS ENUM (
    'Financial',
    'Academic Warning',
    'Military Paperwork',
    'Library Due',
    'Administrative'
);

CREATE TYPE ticket_priority_type AS ENUM (
    'Normal',
    'High',
    'Urgent'
);

CREATE TYPE ticket_status_type AS ENUM (
    'Resolved',
    'Escalated',
    'Open',
    'Closed',
    'Declined'
);

-- ----------------------------------------------------------------------------
-- 2. Core Identity & Access Management: USERS
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    user_id VARCHAR(20) PRIMARY KEY,
    role user_role_type NOT NULL,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NOT NULL,
    personal_email VARCHAR(120) NOT NULL UNIQUE,
    university_email VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL DEFAULT '$2b$12$e8Y2bZ7QYV9vQ4mB1cZ0g.o7hH5kM6lK3pW1yT9xP8uQ0rS5vW2qK',
    is_email_activated BOOLEAN NOT NULL DEFAULT TRUE,
    account_status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (account_status IN ('Active', 'Suspended', 'Pending_Activation')),
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE users IS 'Master authentication and user profile table for all portal actors (Students, Faculty, Advisors, Admins).';
COMMENT ON COLUMN users.user_id IS 'Unique identifier. Student registration ID (e.g. 211003750) or Staff employee ID (e.g. EMP080129).';
COMMENT ON COLUMN users.password_hash IS 'Cryptographic hash (bcrypt/argon2) for secure portal authentication.';
COMMENT ON COLUMN users.is_email_activated IS 'Flags whether the student has verified and activated their institutional @student.aast.edu inbox.';

-- ----------------------------------------------------------------------------
-- 3. Academic Calendar: ACADEMIC_SEMESTERS
-- ----------------------------------------------------------------------------
CREATE TABLE academic_semesters (
    semester_id VARCHAR(30) PRIMARY KEY,
    semester_code VARCHAR(20) NOT NULL UNIQUE,
    academic_year VARCHAR(9) NOT NULL,
    term_season semester_season_type NOT NULL,
    term_order INT NOT NULL,
    is_current BOOLEAN NOT NULL DEFAULT FALSE,
    registration_start_date DATE NOT NULL,
    registration_end_date DATE NOT NULL,
    drop_add_deadline DATE NOT NULL,
    withdrawal_deadline DATE NOT NULL,
    final_exams_start_date DATE NOT NULL
);

COMMENT ON TABLE academic_semesters IS 'Institutional calendar terms with official registration, drop/add, and exam windows.';
COMMENT ON COLUMN academic_semesters.semester_id IS 'Full canonical label (e.g. First Semester / 2026-2027, Summer Semester / 2024-2025).';
COMMENT ON COLUMN academic_semesters.is_current IS 'Boolean flag indicating the active operational semester (First Semester / 2026-2027).';

-- ----------------------------------------------------------------------------
-- 4. Faculty & Staff: ADVISORS
-- ----------------------------------------------------------------------------
CREATE TABLE advisors (
    advisor_id VARCHAR(20) PRIMARY KEY REFERENCES users(user_id) ON DELETE RESTRICT,
    department VARCHAR(80) NOT NULL DEFAULT 'Computer Engineering',
    office_room VARCHAR(50) NOT NULL,
    max_advisees INT NOT NULL DEFAULT 150
);

COMMENT ON TABLE advisors IS 'Academic advisors in the Computer Engineering department assigned to supervise student registration and probation cases.';

-- ----------------------------------------------------------------------------
-- 5. Student Population: STUDENTS
-- ----------------------------------------------------------------------------
CREATE TABLE students (
    student_id VARCHAR(20) PRIMARY KEY REFERENCES users(user_id) ON DELETE RESTRICT,
    major VARCHAR(80) NOT NULL DEFAULT 'Computer Engineering',
    current_semester_level INT NOT NULL CHECK (current_semester_level BETWEEN 1 AND 10),
    total_credits_completed INT NOT NULL CHECK (total_credits_completed >= 0 AND total_credits_completed <= 180),
    gpa NUMERIC(3, 1) CHECK (gpa >= 0.0 AND gpa <= 4.0),
    standing_status VARCHAR(60) NOT NULL,
    consecutive_probation_warnings INT NOT NULL DEFAULT 0 CHECK (consecutive_probation_warnings >= 0),
    enrollment_phase VARCHAR(30) NOT NULL CHECK (enrollment_phase IN ('Freshman', 'Sophomore', 'Junior', 'Senior Year', 'Eligible for Graduation')),
    advisor_id VARCHAR(20) NOT NULL REFERENCES advisors(advisor_id) ON DELETE RESTRICT,
    intake_semester_id VARCHAR(30) REFERENCES academic_semesters(semester_id)
);

COMMENT ON TABLE students IS 'Active undergraduate students currently matriculated in the degree program.';
COMMENT ON COLUMN students.current_semester_level IS 'Calculated strictly as completed_credits / 18 + 1 (capped at 10; 180 credits indicates graduated).';
COMMENT ON COLUMN students.gpa IS 'Cumulative Grade Point Average, rounded half-up to 1 decimal place. NULL for fresh term 1 newcomers.';
COMMENT ON COLUMN students.standing_status IS 'Official standing: Excellent (3.7-4.0), Very Good (3.3-3.6), Good (2.7-3.2), Pass (2.0-2.6), or Academic Probation (1st/2nd Warning).';
COMMENT ON COLUMN students.consecutive_probation_warnings IS 'Counter for consecutive regular semesters below 2.0 GPA. 3rd consecutive warning mandates Change of Major.';

-- ----------------------------------------------------------------------------
-- 6. Course Catalog: COURSES
-- ----------------------------------------------------------------------------
CREATE TABLE courses (
    course_code VARCHAR(15) PRIMARY KEY,
    course_title VARCHAR(120) NOT NULL,
    credit_hours INT NOT NULL CHECK (credit_hours >= 0 AND credit_hours <= 6),
    course_type course_category_type NOT NULL,
    recommended_term VARCHAR(10) NOT NULL,
    lecture_hours_per_week INT NOT NULL DEFAULT 2,
    lab_hours_per_week INT NOT NULL DEFAULT 2,
    passing_score NUMERIC(4, 1) NOT NULL DEFAULT 60.0,
    department VARCHAR(80) NOT NULL DEFAULT 'Computer Engineering',
    description TEXT,
    catalog_order INT NOT NULL DEFAULT 1000   -- tie-break order used by the chatbot's graduation planner
);

COMMENT ON TABLE courses IS 'Official Computer Engineering undergraduate curriculum catalog (180 total credit hours to graduate).';
COMMENT ON COLUMN courses.recommended_term IS 'Canonical semester term recommendation (1-10) for required courses, or Elective.';
COMMENT ON COLUMN courses.passing_score IS 'Minimum overall total mark (out of 100) required to pass the course, subject to the final exam threshold.';

-- ----------------------------------------------------------------------------
-- 7. Prerequisite Graph: COURSE_PREREQUISITES
-- ----------------------------------------------------------------------------
CREATE TABLE course_prerequisites (
    prereq_id VARCHAR(15) PRIMARY KEY,
    course_code VARCHAR(15) NOT NULL REFERENCES courses(course_code) ON DELETE CASCADE,
    prereq_course_code VARCHAR(15) NOT NULL REFERENCES courses(course_code) ON DELETE RESTRICT,
    min_grade letter_grade_type NOT NULL DEFAULT 'D',
    CONSTRAINT unq_course_prereq UNIQUE (course_code, prereq_course_code),
    CONSTRAINT chk_no_self_prereq CHECK (course_code <> prereq_course_code)
);

COMMENT ON TABLE course_prerequisites IS 'Hard course dependencies. A prerequisite cannot be bypassed or taken co-requisite in the same semester.';

-- ----------------------------------------------------------------------------
-- 8. Semester Offerings: COURSE_OFFERINGS
-- ----------------------------------------------------------------------------
CREATE TABLE course_offerings (
    offering_id VARCHAR(25) PRIMARY KEY,
    course_code VARCHAR(15) NOT NULL REFERENCES courses(course_code) ON DELETE RESTRICT,
    semester_id VARCHAR(30) NOT NULL REFERENCES academic_semesters(semester_id) ON DELETE RESTRICT,
    professor_id VARCHAR(20) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    instructor_id VARCHAR(20) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    max_capacity INT NOT NULL DEFAULT 50 CHECK (max_capacity > 0),
    CONSTRAINT unq_offering_instance UNIQUE (course_code, semester_id, offering_id)
);

COMMENT ON TABLE course_offerings IS 'Course sections scheduled for a specific academic semester with designated professor and lab instructor.';

-- ----------------------------------------------------------------------------
-- 9. Class Timetable & Locations: CLASS_SCHEDULES
-- ----------------------------------------------------------------------------
CREATE TABLE class_schedules (
    schedule_id SERIAL PRIMARY KEY,
    offering_id VARCHAR(25) NOT NULL REFERENCES course_offerings(offering_id) ON DELETE CASCADE,
    session_type VARCHAR(15) NOT NULL CHECK (session_type IN ('Lecture', 'Lab', 'Tutorial')),
    day_of_week VARCHAR(15) NOT NULL CHECK (day_of_week IN ('Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday')),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    building VARCHAR(40) NOT NULL,
    room_number VARCHAR(30) NOT NULL,
    CONSTRAINT chk_time_window CHECK (end_time > start_time)
);

COMMENT ON TABLE class_schedules IS 'Weekly scheduled meeting times and lecture hall/laboratory room allocations.';

-- ----------------------------------------------------------------------------
-- 10. Student Enrollments & Coursework Marks: COURSE_ENROLLMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE course_enrollments (
    enrollment_id VARCHAR(20) PRIMARY KEY,
    offering_id VARCHAR(25) NOT NULL REFERENCES course_offerings(offering_id) ON DELETE RESTRICT,
    student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    seventh_week_score NUMERIC(4, 1) CHECK (seventh_week_score IS NULL OR (seventh_week_score >= 0.0 AND seventh_week_score <= 30.0)),
    twelfth_week_score NUMERIC(4, 1) CHECK (twelfth_week_score IS NULL OR (twelfth_week_score >= 0.0 AND twelfth_week_score <= 20.0)),
    prefinal_score NUMERIC(4, 1) CHECK (prefinal_score IS NULL OR (prefinal_score >= 0.0 AND prefinal_score <= 10.0)),
    final_exam_score NUMERIC(4, 1) CHECK (final_exam_score IS NULL OR (final_exam_score >= 0.0 AND final_exam_score <= 40.0)),
    total_score NUMERIC(5, 1) CHECK (total_score IS NULL OR (total_score >= 0.0 AND total_score <= 100.0)),
    attendance_absence_count INT NOT NULL DEFAULT 0 CHECK (attendance_absence_count >= 0),
    instructor_feedback TEXT DEFAULT 'None',
    CONSTRAINT unq_student_offering UNIQUE (offering_id, student_id)
);

COMMENT ON TABLE course_enrollments IS 'Active and historical semester enrollments. In-progress courses hold 7th and 12th week scores, finalizing upon final exams.';
COMMENT ON COLUMN course_enrollments.seventh_week_score IS 'Assessment out of 30 administered in academic week 7.';
COMMENT ON COLUMN course_enrollments.twelfth_week_score IS 'Assessment out of 20 administered in academic week 12.';
COMMENT ON COLUMN course_enrollments.final_exam_score IS 'Final comprehensive exam out of 40. Score strictly below 12.0/40 is an automatic course failure (F).';
COMMENT ON COLUMN course_enrollments.attendance_absence_count IS 'Cumulative absence count. Absences exceeding 15% of scheduled lectures trigger forced administrative withdrawal.';

-- ----------------------------------------------------------------------------
-- 11. Certified Grade Records: STUDENT_TRANSCRIPTS
-- ----------------------------------------------------------------------------
CREATE TABLE student_transcripts (
    transcript_id VARCHAR(20) PRIMARY KEY,
    student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    course_code VARCHAR(15) NOT NULL REFERENCES courses(course_code) ON DELETE RESTRICT,
    semester_taken VARCHAR(30) NOT NULL REFERENCES academic_semesters(semester_id) ON DELETE RESTRICT,
    grade letter_grade_type NOT NULL,
    points NUMERIC(4, 1) NOT NULL CHECK (points >= 0.0),
    status transcript_status_type NOT NULL,
    CONSTRAINT unq_transcript_attempt UNIQUE (student_id, course_code, semester_taken)
);

COMMENT ON TABLE student_transcripts IS 'Official university transcript archive for completed semesters. When a course is repeated, earlier attempts are marked Retaken.';
COMMENT ON COLUMN student_transcripts.grade IS 'Letter grade awarded: A+ (>=97), A (>=93), A- (>=89), B+ (>=84), B (>=80), B- (>=76), C+ (>=73), C (>=70), C- (>=67), D+ (>=64), D (>=60), F (<60).';
COMMENT ON COLUMN student_transcripts.points IS 'Quality points: For 3-cr course: A+ 12, A 11.5, A- 11, B+ 10, B 9, B- 8, C+ 7, C 6, C- 5, D+ 4, D 3, F 0. Scaled by cr/3 and rounded to 1 decimal.';
COMMENT ON COLUMN student_transcripts.status IS 'Passed (counts for credit hours), Failed (outstanding F), or Retaken (superseded by a later attempt).';

-- ----------------------------------------------------------------------------
-- 12. Formal Administrative Requests & Petitions: STUDENT_REQUESTS
-- ----------------------------------------------------------------------------
CREATE TABLE student_requests (
    request_id VARCHAR(25) PRIMARY KEY,
    student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    request_type VARCHAR(60) NOT NULL CHECK (request_type IN (
        'Final Exam Mark Re-check',
        'Overload Permission',
        'Medical Excuse Submission',
        'Credit Transfer',
        'Course Withdrawal',
        'Summer Overload Exception'
    )),
    status request_status_type NOT NULL DEFAULT 'Pending',
    details TEXT NOT NULL,
    assigned_to VARCHAR(20) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    decision_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE student_requests IS 'Formal student petitions and requests routed to Advisors or Department Administration (e.g., mark appeals, medical excuses).';

-- ----------------------------------------------------------------------------
-- 13. Student Administrative & Financial Holds: STUDENT_HOLDS
-- ----------------------------------------------------------------------------
CREATE TABLE student_holds (
    hold_id SERIAL PRIMARY KEY,
    student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    hold_type hold_type_enum NOT NULL,
    reason TEXT NOT NULL,
    blocks_registration BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP WITH TIME ZONE
);

COMMENT ON TABLE student_holds IS 'Administrative, financial, or academic stops placed on a student account that prevent course registration or portal access.';

-- ----------------------------------------------------------------------------
-- 14. Advising Multi-Turn Tickets: ADVISING_TICKETS
-- ----------------------------------------------------------------------------
CREATE TABLE advising_tickets (
    ticket_id VARCHAR(25) PRIMARY KEY,
    student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    intent_category VARCHAR(60) NOT NULL,
    status ticket_status_type NOT NULL DEFAULT 'Resolved',
    priority ticket_priority_type NOT NULL DEFAULT 'Normal',
    assigned_to VARCHAR(20) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    academic_term VARCHAR(30) NOT NULL DEFAULT 'First Semester / 2026-2027',
    academic_week INT NOT NULL DEFAULT 12,
    decision_note TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE advising_tickets IS 'Academic advising ticket headers generated for interactive student-to-bot and student-to-advisor inquiries.';

-- ----------------------------------------------------------------------------
-- 15. Advising Dialogue Messages: ADVISING_MESSAGES
-- ----------------------------------------------------------------------------
CREATE TABLE advising_messages (
    message_id SERIAL PRIMARY KEY,
    ticket_id VARCHAR(25) NOT NULL REFERENCES advising_tickets(ticket_id) ON DELETE CASCADE,
    turn_no INT NOT NULL,
    role VARCHAR(15) NOT NULL CHECK (role IN ('student', 'edubot', 'advisor', 'admin')),
    message_text TEXT NOT NULL,
    sent_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT unq_ticket_turn UNIQUE (ticket_id, turn_no)
);

COMMENT ON TABLE advising_messages IS 'Multi-turn conversation transcript messages for each academic advising ticket.';

-- ----------------------------------------------------------------------------
-- 16. Audit Log: AUDIT_LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE audit_logs (
    log_id BIGSERIAL PRIMARY KEY,
    table_name VARCHAR(50) NOT NULL,
    operation VARCHAR(10) NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
    record_id VARCHAR(50) NOT NULL,
    old_data JSONB,
    new_data JSONB,
    changed_by VARCHAR(50) DEFAULT CURRENT_USER,
    changed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE audit_logs IS 'System-wide immutable audit trail capturing state changes across student grades, standing, and registrations.';

-- ----------------------------------------------------------------------------
-- 17. University Academic Bylaws: REGULATIONS_KNOWLEDGE_BASE
-- ----------------------------------------------------------------------------
CREATE TABLE regulations_knowledge_base (
    rule_code VARCHAR(40) PRIMARY KEY,
    rule_category VARCHAR(50) NOT NULL,
    rule_title VARCHAR(120) NOT NULL,
    official_text TEXT NOT NULL,
    arithmetic_formula TEXT,
    exception_clause TEXT
);

COMMENT ON TABLE regulations_knowledge_base IS 'Official AASTMT Computer Engineering academic bylaws and regulations used directly by the RAG knowledge agent.';

-- ----------------------------------------------------------------------------
-- 18. Indexes for Query Performance & RAG Lookups
-- ----------------------------------------------------------------------------
CREATE INDEX idx_students_advisor ON students(advisor_id);
CREATE INDEX idx_students_standing ON students(standing_status);
CREATE INDEX idx_students_gpa ON students(gpa);
CREATE INDEX idx_enrollments_student ON course_enrollments(student_id);
CREATE INDEX idx_enrollments_offering ON course_enrollments(offering_id);
CREATE INDEX idx_transcripts_student ON student_transcripts(student_id);
CREATE INDEX idx_transcripts_course ON student_transcripts(course_code);
CREATE INDEX idx_offerings_semester ON course_offerings(semester_id);
CREATE INDEX idx_offerings_course ON course_offerings(course_code);
CREATE INDEX idx_schedules_offering ON class_schedules(offering_id);
CREATE INDEX idx_requests_student ON student_requests(student_id);
CREATE INDEX idx_tickets_student ON advising_tickets(student_id);
CREATE INDEX idx_tickets_intent ON advising_tickets(intent_category);
CREATE INDEX idx_messages_ticket ON advising_messages(ticket_id);
CREATE INDEX idx_audit_table_record ON audit_logs(table_name, record_id);

-- ----------------------------------------------------------------------------
-- 17b. Advisor Schedule Approval Tickets: SCHEDULE_TICKETS
-- ----------------------------------------------------------------------------
CREATE TABLE schedule_tickets (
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

CREATE INDEX idx_schedule_tickets_advisor ON schedule_tickets(advisor_id, status);
CREATE INDEX idx_schedule_tickets_student ON schedule_tickets(student_id, term, status);

-- ----------------------------------------------------------------------------
-- 19. Database Triggers & Stored Procedures
-- ----------------------------------------------------------------------------

-- Trigger 1: Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION update_timestamp_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

CREATE TRIGGER trg_requests_updated_at
BEFORE UPDATE ON student_requests
FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

-- Trigger 2: Audit Logging Trigger for Course Enrollments
CREATE OR REPLACE FUNCTION audit_enrollment_changes()
RETURNS TRIGGER AS $$
BEGIN
    IF (TG_OP = 'UPDATE') THEN
        INSERT INTO audit_logs (table_name, operation, record_id, old_data, new_data)
        VALUES ('course_enrollments', 'UPDATE', NEW.enrollment_id, to_jsonb(OLD), to_jsonb(NEW));
        RETURN NEW;
    ELSIF (TG_OP = 'DELETE') THEN
        INSERT INTO audit_logs (table_name, operation, record_id, old_data, new_data)
        VALUES ('course_enrollments', 'DELETE', OLD.enrollment_id, to_jsonb(OLD), NULL);
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_course_enrollments
AFTER UPDATE OR DELETE ON course_enrollments
FOR EACH ROW EXECUTE FUNCTION audit_enrollment_changes();
