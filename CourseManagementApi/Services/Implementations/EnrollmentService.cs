using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Enrollment;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class EnrollmentService : IEnrollmentService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;

    public EnrollmentService(EduBotDb db, ICurrentUserService currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    private const string BaseSelectSql = @"
        SELECT e.enrollment_id, e.student_id, u.first_name || ' ' || u.last_name AS student_name,
               o.course_code, c.course_title, o.semester_id,
               e.seventh_week_score, e.twelfth_week_score, e.prefinal_score,
               e.final_exam_score, e.total_score, e.attendance_absence_count
        FROM course_enrollments e
        JOIN course_offerings o ON o.offering_id = e.offering_id
        JOIN academic_semesters s ON s.semester_id = o.semester_id
        JOIN courses c ON c.course_code = o.course_code
        JOIN users u ON u.user_id = e.student_id";

    public async Task<IReadOnlyList<EnrollmentReadDto>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        if (_currentUser.IsAdmin)
        {
            // Return current-semester enrollments (fast & relevant instead of dumping 31k historical rows)
            cmd.CommandText = $"{BaseSelectSql} WHERE s.is_current = TRUE ORDER BY e.student_id, o.course_code;";
        }
        else if (_currentUser.IsStudent && !string.IsNullOrWhiteSpace(_currentUser.UserId))
        {
            cmd.CommandText = $"{BaseSelectSql} WHERE e.student_id = @uid AND s.is_current = TRUE ORDER BY o.course_code;";
            cmd.Parameters.AddWithValue("uid", _currentUser.UserId);
        }
        else if (_currentUser.IsInstructor && !string.IsNullOrWhiteSpace(_currentUser.UserId))
        {
            cmd.CommandText = $"{BaseSelectSql} WHERE s.is_current = TRUE AND (o.professor_id = @uid OR o.instructor_id = @uid) ORDER BY o.course_code, student_name;";
            cmd.Parameters.AddWithValue("uid", _currentUser.UserId);
        }
        else
        {
            throw new ForbiddenException("You are not allowed to list enrollments.");
        }

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<EnrollmentReadDto>();
        while (await reader.ReadAsync(cancellationToken))
            list.Add(MapEnrollment(reader));
        return list;
    }

    public async Task<EnrollmentReadDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand($"{BaseSelectSql} WHERE e.enrollment_id = @id LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("id", id);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return null;

        var dto = MapEnrollment(reader);
        if (_currentUser.IsAdmin || _currentUser.IsInstructor ||
            (_currentUser.IsStudent && string.Equals(_currentUser.UserId, dto.StudentId, StringComparison.OrdinalIgnoreCase)))
            return dto;

        throw new ForbiddenException("You are not allowed to view this enrollment.");
    }

    public async Task<EnrollmentReadDto> CreateAsync(CreateEnrollmentDto dto, CancellationToken cancellationToken = default)
    {
        if (_currentUser.IsStudent && !string.Equals(_currentUser.UserId, dto.StudentId, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("Students may only enroll themselves.");
        if (!_currentUser.IsAdmin && !_currentUser.IsStudent)
            throw new ForbiddenException("You are not allowed to create enrollments.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        // Find an offering for this course in the current semester (or create one if none exists)
        string? offeringId;
        await using (var offCmd = new NpgsqlCommand(@"
            SELECT o.offering_id
            FROM course_offerings o
            JOIN academic_semesters s ON s.semester_id = o.semester_id AND s.is_current = TRUE
            WHERE o.course_code = @code
            LIMIT 1;", conn))
        {
            offCmd.Parameters.AddWithValue("code", dto.CourseId);
            offeringId = (await offCmd.ExecuteScalarAsync(cancellationToken))?.ToString();
        }

        if (offeringId == null)
        {
            // Create a current-semester offering automatically if the course exists
            await using var courseExists = new NpgsqlCommand("SELECT COUNT(*) FROM courses WHERE course_code = @code;", conn);
            courseExists.Parameters.AddWithValue("code", dto.CourseId);
            if (Convert.ToInt64(await courseExists.ExecuteScalarAsync(cancellationToken)) == 0)
                throw new BadRequestException("Course not found.");

            string currentSem;
            await using (var semCmd = new NpgsqlCommand("SELECT semester_id FROM academic_semesters WHERE is_current = TRUE LIMIT 1;", conn))
            {
                currentSem = (await semCmd.ExecuteScalarAsync(cancellationToken))?.ToString()
                    ?? throw new InvalidOperationException("No current semester configured.");
            }

            string profId, instId;
            await using (var pCmd = new NpgsqlCommand("SELECT user_id FROM users WHERE role::text IN ('Professor', 'Instructor') LIMIT 1;", conn))
                profId = (await pCmd.ExecuteScalarAsync(cancellationToken))?.ToString() ?? "Admin";
            await using (var iCmd = new NpgsqlCommand("SELECT user_id FROM users WHERE role::text IN ('Professor', 'Instructor') OFFSET 1 LIMIT 1;", conn))
                instId = (await iCmd.ExecuteScalarAsync(cancellationToken))?.ToString() ?? profId;

            offeringId = $"OFF2026_{dto.CourseId}";
            if (offeringId.Length > 25) offeringId = offeringId[..25];

            await using var createOff = new NpgsqlCommand(@"
                INSERT INTO course_offerings (offering_id, course_code, semester_id, professor_id, instructor_id, max_capacity)
                VALUES (@oid, @code, @sem, @prof, @inst, 50)
                ON CONFLICT (offering_id) DO NOTHING;", conn);
            createOff.Parameters.AddWithValue("oid", offeringId);
            createOff.Parameters.AddWithValue("code", dto.CourseId);
            createOff.Parameters.AddWithValue("sem", currentSem);
            createOff.Parameters.AddWithValue("prof", profId);
            createOff.Parameters.AddWithValue("inst", instId);
            await createOff.ExecuteNonQueryAsync(cancellationToken);
        }

        // Check duplicate enrollment
        await using (var dupCmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM course_enrollments WHERE offering_id = @oid AND student_id = @sid;", conn))
        {
            dupCmd.Parameters.AddWithValue("oid", offeringId);
            dupCmd.Parameters.AddWithValue("sid", dto.StudentId);
            if (Convert.ToInt64(await dupCmd.ExecuteScalarAsync(cancellationToken)) > 0)
                throw new BadRequestException("Student is already enrolled in this course for the current semester.");
        }

        var enrollmentId = $"ENR{Random.Shared.Next(100000, 999999)}";
        await using (var insCmd = new NpgsqlCommand(@"
            INSERT INTO course_enrollments (enrollment_id, offering_id, student_id, attendance_absence_count)
            VALUES (@eid, @oid, @sid, 0);", conn))
        {
            insCmd.Parameters.AddWithValue("eid", enrollmentId);
            insCmd.Parameters.AddWithValue("oid", offeringId);
            insCmd.Parameters.AddWithValue("sid", dto.StudentId);
            await insCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return (await GetByIdAsync(enrollmentId, cancellationToken))!;
    }

    public async Task<EnrollmentReadDto?> UpdateAsync(string id, UpdateEnrollmentDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !_currentUser.IsInstructor)
            throw new ForbiddenException("Only administrators or professors can update grades.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        // Fetch existing scores so we can auto-calculate total_score from 7th + 12th + prefinal + final
        decimal? curW7 = null, curW12 = null, curPre = null, curFin = null;
        await using (var getCmd = new NpgsqlCommand(
            "SELECT seventh_week_score, twelfth_week_score, prefinal_score, final_exam_score FROM course_enrollments WHERE enrollment_id = @id;", conn))
        {
            getCmd.Parameters.AddWithValue("id", id);
            await using var r = await getCmd.ExecuteReaderAsync(cancellationToken);
            if (!await r.ReadAsync(cancellationToken))
                return null;
            curW7 = r.IsDBNull(0) ? null : r.GetDecimal(0);
            curW12 = r.IsDBNull(1) ? null : r.GetDecimal(1);
            curPre = r.IsDBNull(2) ? null : r.GetDecimal(2);
            curFin = r.IsDBNull(3) ? null : r.GetDecimal(3);
        }

        var w7 = dto.SeventhWeekScore ?? curW7;
        var w12 = dto.TwelfthWeekScore ?? curW12;
        var pre = dto.PrefinalScore ?? curPre;
        var fin = dto.FinalExamScore ?? curFin;

        decimal? total = null;
        if (w7.HasValue || w12.HasValue || pre.HasValue || fin.HasValue)
        {
            var sum = (w7 ?? 0m) + (w12 ?? 0m) + (pre ?? 0m) + (fin ?? 0m);
            total = Math.Min(100m, Math.Max(0m, Math.Round(sum, 1)));
        }

        await using var cmd = new NpgsqlCommand(@"
            UPDATE course_enrollments
            SET seventh_week_score = @w7,
                twelfth_week_score = @w12,
                prefinal_score = @pre,
                final_exam_score = @fin,
                total_score = @total
            WHERE enrollment_id = @id;", conn);

        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("w7", (object?)w7 ?? DBNull.Value);
        cmd.Parameters.AddWithValue("w12", (object?)w12 ?? DBNull.Value);
        cmd.Parameters.AddWithValue("pre", (object?)pre ?? DBNull.Value);
        cmd.Parameters.AddWithValue("fin", (object?)fin ?? DBNull.Value);
        cmd.Parameters.AddWithValue("total", (object?)total ?? DBNull.Value);

        await cmd.ExecuteNonQueryAsync(cancellationToken);
        return await GetByIdAsync(id, cancellationToken);
    }

    public async Task DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        var existing = await GetByIdAsync(id, cancellationToken);
        if (existing == null)
            throw new NotFoundException("Enrollment not found.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand("DELETE FROM course_enrollments WHERE enrollment_id = @id;", conn);
        cmd.Parameters.AddWithValue("id", id);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    private static string? ComputeLetterGrade(decimal? total, decimal? finalExam)
    {
        if (!total.HasValue) return null;
        if (finalExam.HasValue && finalExam.Value < 12.0m) return "F";
        return total.Value switch
        {
            >= 97m => "A+",
            >= 93m => "A",
            >= 89m => "A-",
            >= 84m => "B+",
            >= 80m => "B",
            >= 76m => "B-",
            >= 73m => "C+",
            >= 70m => "C",
            >= 67m => "C-",
            >= 64m => "D+",
            >= 60m => "D",
            _ => "F"
        };
    }

    private static EnrollmentReadDto MapEnrollment(NpgsqlDataReader r)
    {
        var fin = r.IsDBNull(9) ? (decimal?)null : r.GetDecimal(9);
        var total = r.IsDBNull(10) ? (decimal?)null : r.GetDecimal(10);
        return new EnrollmentReadDto
        {
            Id = r.GetString(0),
            StudentId = r.GetString(1),
            StudentName = r.GetString(2),
            CourseId = r.GetString(3),
            CourseCode = r.GetString(3),
            CourseTitle = r.GetString(4),
            SemesterId = r.GetString(5),
            SeventhWeekScore = r.IsDBNull(6) ? null : r.GetDecimal(6),
            TwelfthWeekScore = r.IsDBNull(7) ? null : r.GetDecimal(7),
            PrefinalScore = r.IsDBNull(8) ? null : r.GetDecimal(8),
            FinalExamScore = fin,
            Grade = total,
            LetterGrade = ComputeLetterGrade(total, fin),
            AttendanceAbsenceCount = r.GetInt32(11)
        };
    }
}
