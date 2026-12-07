using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Enrollment;
using CourseManagementApi.DTOs.Student;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class StudentService : IStudentService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;

    public StudentService(EduBotDb db, ICurrentUserService currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    private const string StudentSelectSql = @"
        SELECT s.student_id, u.first_name, u.last_name, u.university_email,
               s.major, s.current_semester_level, s.total_credits_completed,
               s.gpa, s.standing_status, s.enrollment_phase, s.advisor_id,
               COALESCE(au.first_name || ' ' || au.last_name, s.advisor_id) AS advisor_name
        FROM students s
        JOIN users u ON u.user_id = s.student_id
        LEFT JOIN users au ON au.user_id = s.advisor_id";

    public async Task<IReadOnlyList<StudentReadDto>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        string sql;
        var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        if (_currentUser.IsAdmin || _currentUser.IsInstructor)
        {
            sql = $"{StudentSelectSql} ORDER BY s.student_id;";
        }
        else if (_currentUser.IsStudent && !string.IsNullOrWhiteSpace(_currentUser.UserId))
        {
            sql = $"{StudentSelectSql} WHERE s.student_id = @uid;";
            cmd.Parameters.AddWithValue("uid", _currentUser.UserId);
        }
        else
        {
            throw new ForbiddenException("You are not allowed to list students.");
        }

        cmd.CommandText = sql;
        await using (cmd)
        await using (var reader = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            var list = new List<StudentReadDto>();
            while (await reader.ReadAsync(cancellationToken))
                list.Add(MapStudent(reader));
            return list;
        }
    }

    public async Task<StudentReadDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand($"{StudentSelectSql} WHERE s.student_id = @id LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("id", id);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return null;

        var dto = MapStudent(reader);
        if (_currentUser.IsAdmin || _currentUser.IsInstructor)
            return dto;

        if (_currentUser.IsStudent && string.Equals(_currentUser.UserId, dto.UserId, StringComparison.OrdinalIgnoreCase))
            return dto;

        throw new ForbiddenException("You are not allowed to view this student.");
    }

    public async Task<StudentReadDto> CreateAsync(CreateStudentDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can create students.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        await using (var dupCmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM users WHERE LOWER(user_id) = LOWER(@uid) OR LOWER(university_email) = LOWER(@email);", conn))
        {
            dupCmd.Parameters.AddWithValue("uid", dto.UniversityId);
            dupCmd.Parameters.AddWithValue("email", dto.Email);
            if (Convert.ToInt64(await dupCmd.ExecuteScalarAsync(cancellationToken)) > 0)
                throw new BadRequestException("A student with this University ID or email already exists.");
        }

        var parts = dto.FullName.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        var firstName = parts.Length > 0 ? parts[0] : dto.FullName;
        var lastName = parts.Length > 1 ? parts[1] : "Student";
        var hash = BCrypt.Net.BCrypt.HashPassword(dto.Password);

        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            await using (var userCmd = new NpgsqlCommand(@"
                INSERT INTO users (user_id, role, first_name, last_name, personal_email, university_email, password_hash)
                VALUES (@uid, 'Student'::user_role_type, @fn, @ln, @pemail, @uemail, @hash);", conn, tx))
            {
                userCmd.Parameters.AddWithValue("uid", dto.UniversityId);
                userCmd.Parameters.AddWithValue("fn", firstName);
                userCmd.Parameters.AddWithValue("ln", lastName);
                userCmd.Parameters.AddWithValue("pemail", $"{dto.UniversityId.ToLowerInvariant()}.personal@gmail.com");
                userCmd.Parameters.AddWithValue("uemail", dto.Email);
                userCmd.Parameters.AddWithValue("hash", hash);
                await userCmd.ExecuteNonQueryAsync(cancellationToken);
            }

            string advisorId;
            await using (var advCmd = new NpgsqlCommand("SELECT advisor_id FROM advisors LIMIT 1;", conn, tx))
            {
                advisorId = (await advCmd.ExecuteScalarAsync(cancellationToken))?.ToString()
                    ?? throw new InvalidOperationException("No advisors found.");
            }

            string? currentSem;
            await using (var semCmd = new NpgsqlCommand("SELECT semester_id FROM academic_semesters WHERE is_current = TRUE LIMIT 1;", conn, tx))
            {
                currentSem = (await semCmd.ExecuteScalarAsync(cancellationToken))?.ToString();
            }

            await using (var studCmd = new NpgsqlCommand(@"
                INSERT INTO students (student_id, major, current_semester_level, total_credits_completed, gpa, standing_status, consecutive_probation_warnings, enrollment_phase, advisor_id, intake_semester_id)
                VALUES (@sid, 'Computer Engineering', 1, 0, NULL, 'Good', 0, 'Freshman', @adv, @sem);", conn, tx))
            {
                studCmd.Parameters.AddWithValue("sid", dto.UniversityId);
                studCmd.Parameters.AddWithValue("adv", advisorId);
                studCmd.Parameters.AddWithValue("sem", (object?)currentSem ?? DBNull.Value);
                await studCmd.ExecuteNonQueryAsync(cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        return (await GetByIdAsync(dto.UniversityId, cancellationToken))!;
    }

    public async Task<StudentReadDto?> UpdateAsync(string id, UpdateStudentDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !string.Equals(_currentUser.UserId, id, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("You can only update your own student record.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using (var checkCmd = new NpgsqlCommand("SELECT COUNT(*) FROM students WHERE student_id = @id;", conn))
        {
            checkCmd.Parameters.AddWithValue("id", id);
            if (Convert.ToInt64(await checkCmd.ExecuteScalarAsync(cancellationToken)) == 0)
                return null;
        }

        if (!string.IsNullOrWhiteSpace(dto.FullName))
        {
            var parts = dto.FullName.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
            var fn = parts[0];
            var ln = parts.Length > 1 ? parts[1] : "";
            await using var cmd = new NpgsqlCommand("UPDATE users SET first_name = @fn, last_name = @ln WHERE user_id = @id;", conn);
            cmd.Parameters.AddWithValue("fn", fn);
            cmd.Parameters.AddWithValue("ln", ln);
            cmd.Parameters.AddWithValue("id", id);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        if (!string.IsNullOrWhiteSpace(dto.Level))
        {
            await using var cmd = new NpgsqlCommand("UPDATE students SET major = @major WHERE student_id = @id;", conn);
            cmd.Parameters.AddWithValue("major", dto.Level);
            cmd.Parameters.AddWithValue("id", id);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return await GetByIdAsync(id, cancellationToken);
    }

    public async Task DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can delete students.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            int affected;
            await using (var delStud = new NpgsqlCommand("DELETE FROM students WHERE student_id = @id;", conn, tx))
            {
                delStud.Parameters.AddWithValue("id", id);
                affected = await delStud.ExecuteNonQueryAsync(cancellationToken);
            }
            if (affected == 0)
                throw new NotFoundException("Student not found.");

            await using (var delUser = new NpgsqlCommand("DELETE FROM users WHERE user_id = @id;", conn, tx))
            {
                delUser.Parameters.AddWithValue("id", id);
                await delUser.ExecuteNonQueryAsync(cancellationToken);
            }
            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }
    }

    public async Task<IReadOnlyList<EnrollmentReadDto>> GetEnrollmentsAsync(string studentId, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !_currentUser.IsInstructor &&
            !string.Equals(_currentUser.UserId, studentId, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("You can only view your own enrollments.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT e.enrollment_id, e.student_id, u.first_name || ' ' || u.last_name AS student_name,
                   o.course_code, c.course_title, o.semester_id,
                   e.seventh_week_score, e.twelfth_week_score, e.prefinal_score,
                   e.final_exam_score, e.total_score, e.attendance_absence_count
            FROM course_enrollments e
            JOIN course_offerings o ON o.offering_id = e.offering_id
            JOIN courses c ON c.course_code = o.course_code
            JOIN users u ON u.user_id = e.student_id
            JOIN academic_semesters sem ON sem.semester_id = o.semester_id
            WHERE e.student_id = @sid
            ORDER BY sem.term_order DESC, o.course_code;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("sid", studentId);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<EnrollmentReadDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new EnrollmentReadDto
            {
                Id = reader.GetString(0),
                StudentId = reader.GetString(1),
                StudentName = reader.GetString(2),
                CourseId = reader.GetString(3),
                CourseCode = reader.GetString(3),
                CourseTitle = reader.GetString(4),
                SemesterId = reader.GetString(5),
                SeventhWeekScore = reader.IsDBNull(6) ? null : reader.GetDecimal(6),
                TwelfthWeekScore = reader.IsDBNull(7) ? null : reader.GetDecimal(7),
                PrefinalScore = reader.IsDBNull(8) ? null : reader.GetDecimal(8),
                FinalExamScore = reader.IsDBNull(9) ? null : reader.GetDecimal(9),
                Grade = reader.IsDBNull(10) ? null : reader.GetDecimal(10),
                AttendanceAbsenceCount = reader.GetInt32(11)
            });
        }
        return list;
    }

    public async Task<IReadOnlyList<TranscriptEntryDto>> GetTranscriptAsync(string studentId, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !_currentUser.IsInstructor &&
            !string.Equals(_currentUser.UserId, studentId, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("You can only view your own transcript.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT t.transcript_id, t.course_code, c.course_title, c.credit_hours,
                   t.semester_taken, s.term_season::text, s.academic_year, s.term_order,
                   ce.seventh_week_score, ce.twelfth_week_score, ce.prefinal_score,
                   ce.final_exam_score, ce.total_score,
                   t.grade::text, t.points, t.status::text
            FROM student_transcripts t
            JOIN courses c ON c.course_code = t.course_code
            JOIN academic_semesters s ON s.semester_id = t.semester_taken
            LEFT JOIN LATERAL (
                SELECT e.seventh_week_score, e.twelfth_week_score, e.prefinal_score,
                       e.final_exam_score, e.total_score
                FROM course_enrollments e
                JOIN course_offerings o ON o.offering_id = e.offering_id
                WHERE e.student_id = t.student_id
                  AND o.course_code = t.course_code
                  AND o.semester_id = t.semester_taken
                LIMIT 1
            ) ce ON TRUE
            WHERE t.student_id = @sid
            ORDER BY s.term_order DESC, t.course_code;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("sid", studentId);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<TranscriptEntryDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new TranscriptEntryDto
            {
                TranscriptId = reader.GetString(0),
                CourseCode = reader.GetString(1),
                CourseTitle = reader.GetString(2),
                CreditHours = reader.GetInt32(3),
                SemesterTaken = reader.GetString(4),
                TermSeason = reader.GetString(5),
                AcademicYear = reader.GetString(6),
                TermOrder = reader.GetInt32(7),
                SeventhWeekScore = reader.IsDBNull(8) ? null : reader.GetDecimal(8),
                TwelfthWeekScore = reader.IsDBNull(9) ? null : reader.GetDecimal(9),
                PrefinalScore = reader.IsDBNull(10) ? null : reader.GetDecimal(10),
                FinalExamScore = reader.IsDBNull(11) ? null : reader.GetDecimal(11),
                TotalScore = reader.IsDBNull(12) ? null : reader.GetDecimal(12),
                Grade = reader.GetString(13),
                Points = reader.GetDecimal(14),
                Status = reader.GetString(15)
            });
        }
        return list;
    }

    public async Task<IReadOnlyList<ScheduleEntryDto>> GetScheduleAsync(string studentId, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !_currentUser.IsInstructor &&
            !string.Equals(_currentUser.UserId, studentId, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("You can only view your own schedule.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT o.course_code, c.course_title, cs.session_type, cs.day_of_week,
                   to_char(cs.start_time, 'HH24:MI') AS start_time,
                   to_char(cs.end_time, 'HH24:MI') AS end_time,
                   cs.building, cs.room_number,
                   CASE
                       WHEN cs.session_type = 'Lecture' THEN pu.first_name || ' ' || pu.last_name
                       ELSE iu.first_name || ' ' || iu.last_name
                   END AS instructor_name
            FROM class_schedules cs
            JOIN course_offerings o ON o.offering_id = cs.offering_id
            JOIN course_enrollments e ON e.offering_id = o.offering_id
            JOIN courses c ON c.course_code = o.course_code
            JOIN academic_semesters s ON s.semester_id = o.semester_id AND s.is_current = TRUE
            JOIN users pu ON pu.user_id = o.professor_id
            JOIN users iu ON iu.user_id = o.instructor_id
            WHERE e.student_id = @sid
            ORDER BY
                CASE cs.day_of_week
                    WHEN 'Saturday' THEN 1
                    WHEN 'Sunday' THEN 2
                    WHEN 'Monday' THEN 3
                    WHEN 'Tuesday' THEN 4
                    WHEN 'Wednesday' THEN 5
                    WHEN 'Thursday' THEN 6
                    ELSE 7
                END,
                cs.start_time;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("sid", studentId);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<ScheduleEntryDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new ScheduleEntryDto
            {
                CourseCode = reader.GetString(0),
                CourseTitle = reader.GetString(1),
                SessionType = reader.GetString(2),
                DayOfWeek = reader.GetString(3),
                StartTime = reader.GetString(4),
                EndTime = reader.GetString(5),
                Building = reader.GetString(6),
                RoomNumber = reader.GetString(7),
                InstructorName = reader.GetString(8)
            });
        }
        return list;
    }

    private static StudentReadDto MapStudent(NpgsqlDataReader r)
    {
        var sid = r.GetString(0);
        var sem = r.GetInt32(5);
        var phase = r.GetString(9);
        return new StudentReadDto
        {
            Id = sid,
            UserId = sid,
            UniversityId = sid,
            FullName = $"{r.GetString(1)} {r.GetString(2)}".Trim(),
            Email = r.GetString(3),
            Major = r.GetString(4),
            CurrentSemesterLevel = sem,
            Level = $"Semester {sem} ({phase})",
            TotalCreditsCompleted = r.GetInt32(6),
            Gpa = r.IsDBNull(7) ? null : r.GetDecimal(7),
            StandingStatus = r.GetString(8),
            EnrollmentPhase = phase,
            AdvisorId = r.GetString(10),
            AdvisorName = r.GetString(11)
        };
    }
}
