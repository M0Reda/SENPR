using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Course;
using CourseManagementApi.DTOs.Enrollment;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class CourseService : ICourseService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;

    public CourseService(EduBotDb db, ICurrentUserService currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    private const string CourseSelectSql = @"
        SELECT c.course_code, c.course_title, c.description, c.credit_hours,
               c.course_type::text, c.recommended_term, c.department,
               co.professor_id, co.prof_name
        FROM courses c
        LEFT JOIN LATERAL (
            SELECT o.professor_id, u.first_name || ' ' || u.last_name AS prof_name
            FROM course_offerings o
            JOIN academic_semesters s ON s.semester_id = o.semester_id
            JOIN users u ON u.user_id = o.professor_id
            WHERE o.course_code = c.course_code
            ORDER BY s.is_current DESC, s.term_order DESC
            LIMIT 1
        ) co ON TRUE";

    public async Task<IReadOnlyList<CourseReadDto>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        if (_currentUser.IsInstructor && !string.IsNullOrWhiteSpace(_currentUser.UserId))
        {
            cmd.CommandText = @"
                SELECT DISTINCT c.course_code, c.course_title, c.description, c.credit_hours,
                       c.course_type::text, c.recommended_term, c.department,
                       o.professor_id, u.first_name || ' ' || u.last_name AS prof_name
                FROM course_offerings o
                JOIN courses c ON c.course_code = o.course_code
                JOIN academic_semesters s ON s.semester_id = o.semester_id AND s.is_current = TRUE
                JOIN users u ON u.user_id = o.professor_id
                WHERE o.professor_id = @uid OR o.instructor_id = @uid
                ORDER BY c.course_code;";
            cmd.Parameters.AddWithValue("uid", _currentUser.UserId);
        }
        else if (_currentUser.IsAdmin || _currentUser.IsStudent)
        {
            cmd.CommandText = $"{CourseSelectSql} ORDER BY c.recommended_term, c.course_code;";
        }
        else
        {
            throw new ForbiddenException("You are not allowed to list courses.");
        }

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<CourseReadDto>();
        while (await reader.ReadAsync(cancellationToken))
            list.Add(MapCourse(reader));
        return list;
    }

    public async Task<CourseReadDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand($"{CourseSelectSql} WHERE c.course_code = @code LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("code", id);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return null;

        return MapCourse(reader);
    }

    public async Task<CourseReadDto> CreateAsync(CreateCourseDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can create courses.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using (var dupCmd = new NpgsqlCommand("SELECT COUNT(*) FROM courses WHERE course_code = @code;", conn))
        {
            dupCmd.Parameters.AddWithValue("code", dto.Code.Trim());
            if (Convert.ToInt64(await dupCmd.ExecuteScalarAsync(cancellationToken)) > 0)
                throw new BadRequestException("Course code already exists.");
        }

        var courseType = string.Equals(dto.CourseType, "Elective", StringComparison.OrdinalIgnoreCase)
            ? "Elective" : "Required";

        await using (var cmd = new NpgsqlCommand(@"
            INSERT INTO courses (course_code, course_title, credit_hours, course_type, recommended_term, department, description)
            VALUES (@code, @title, @credits, @ctype::course_category_type, @term, @dept, @desc);", conn))
        {
            cmd.Parameters.AddWithValue("code", dto.Code.Trim());
            cmd.Parameters.AddWithValue("title", dto.Title.Trim());
            cmd.Parameters.AddWithValue("credits", dto.CreditHours);
            cmd.Parameters.AddWithValue("ctype", courseType);
            cmd.Parameters.AddWithValue("term", string.IsNullOrWhiteSpace(dto.RecommendedTerm) ? "1" : dto.RecommendedTerm.Trim());
            cmd.Parameters.AddWithValue("dept", string.IsNullOrWhiteSpace(dto.Department) ? "Computer Engineering" : dto.Department.Trim());
            cmd.Parameters.AddWithValue("desc", (object?)dto.Description ?? DBNull.Value);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return (await GetByIdAsync(dto.Code.Trim(), cancellationToken))!;
    }

    public async Task<CourseReadDto?> UpdateAsync(string id, UpdateCourseDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can update courses.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(@"
            UPDATE courses
            SET course_title = COALESCE(@title, course_title),
                description = COALESCE(@desc, description),
                credit_hours = COALESCE(@credits, credit_hours),
                course_type = COALESCE(@ctype::course_category_type, course_type),
                recommended_term = COALESCE(@term, recommended_term),
                department = COALESCE(@dept, department)
            WHERE course_code = @code;", conn);

        cmd.Parameters.AddWithValue("code", id);
        cmd.Parameters.AddWithValue("title", (object?)dto.Title ?? DBNull.Value);
        cmd.Parameters.AddWithValue("desc", (object?)dto.Description ?? DBNull.Value);
        cmd.Parameters.AddWithValue("credits", (object?)dto.CreditHours ?? DBNull.Value);
        cmd.Parameters.AddWithValue("ctype", (object?)dto.CourseType ?? DBNull.Value);
        cmd.Parameters.AddWithValue("term", (object?)dto.RecommendedTerm ?? DBNull.Value);
        cmd.Parameters.AddWithValue("dept", (object?)dto.Department ?? DBNull.Value);

        if (await cmd.ExecuteNonQueryAsync(cancellationToken) == 0)
            return null;

        return await GetByIdAsync(id, cancellationToken);
    }

    public async Task DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can delete courses.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        try
        {
            await using var cmd = new NpgsqlCommand("DELETE FROM courses WHERE course_code = @code;", conn);
            cmd.Parameters.AddWithValue("code", id);
            if (await cmd.ExecuteNonQueryAsync(cancellationToken) == 0)
                throw new NotFoundException("Course not found.");
        }
        catch (PostgresException ex) when (ex.SqlState == "23503")
        {
            throw new BadRequestException("Cannot delete course because it has existing offerings, prerequisites, or transcripts.");
        }
    }

    public async Task<IReadOnlyList<EnrollmentReadDto>> GetStudentsAsync(string courseId, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !_currentUser.IsInstructor)
            throw new ForbiddenException("You are not allowed to view course rosters.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT e.enrollment_id, e.student_id, u.first_name || ' ' || u.last_name AS student_name,
                   o.course_code, c.course_title, o.semester_id,
                   e.seventh_week_score, e.twelfth_week_score, e.prefinal_score,
                   e.final_exam_score, e.total_score, e.attendance_absence_count
            FROM course_enrollments e
            JOIN course_offerings o ON o.offering_id = e.offering_id
            JOIN academic_semesters s ON s.semester_id = o.semester_id AND s.is_current = TRUE
            JOIN courses c ON c.course_code = o.course_code
            JOIN users u ON u.user_id = e.student_id
            WHERE o.course_code = @code
            ORDER BY student_name;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("code", courseId);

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

    public async Task<IReadOnlyList<CoursePrerequisiteDto>> GetPrerequisitesAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT course_code, prereq_course_code, min_grade::text
            FROM course_prerequisites
            ORDER BY course_code, prereq_course_code;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);

        var list = new List<CoursePrerequisiteDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new CoursePrerequisiteDto
            {
                CourseCode = reader.GetString(0),
                PrereqCourseCode = reader.GetString(1),
                MinGrade = reader.GetString(2)
            });
        }
        return list;
    }

    private static CourseReadDto MapCourse(NpgsqlDataReader r)
    {
        var code = r.GetString(0);
        return new CourseReadDto
        {
            Id = code,
            Code = code,
            Title = r.GetString(1),
            Description = r.IsDBNull(2) ? null : r.GetString(2),
            CreditHours = r.GetInt32(3),
            CourseType = r.GetString(4),
            RecommendedTerm = r.GetString(5),
            Department = r.GetString(6),
            InstructorId = r.IsDBNull(7) ? null : r.GetString(7),
            InstructorName = r.IsDBNull(8) ? null : r.GetString(8)
        };
    }
}
