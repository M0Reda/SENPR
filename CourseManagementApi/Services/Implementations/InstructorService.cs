using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Course;
using CourseManagementApi.DTOs.Instructor;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class InstructorService : IInstructorService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;

    public InstructorService(EduBotDb db, ICurrentUserService currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    private const string StaffSelectSql = @"
        SELECT u.user_id, u.first_name, u.last_name, u.university_email, u.role::text,
               COALESCE(a.department, 'Computer Engineering') AS department,
               a.office_room, u.created_at
        FROM users u
        LEFT JOIN advisors a ON a.advisor_id = u.user_id
        WHERE u.role::text IN ('Professor', 'Instructor', 'Advisor')";

    public async Task<IReadOnlyList<InstructorReadDto>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        if (_currentUser.IsAdmin || _currentUser.IsStudent)
        {
            cmd.CommandText = $"{StaffSelectSql} ORDER BY u.role::text, u.first_name, u.last_name;";
        }
        else if (_currentUser.IsInstructor && !string.IsNullOrWhiteSpace(_currentUser.UserId))
        {
            cmd.CommandText = $"{StaffSelectSql} AND u.user_id = @uid;";
            cmd.Parameters.AddWithValue("uid", _currentUser.UserId);
        }
        else
        {
            throw new ForbiddenException("You are not allowed to list instructors.");
        }

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<InstructorReadDto>();
        while (await reader.ReadAsync(cancellationToken))
            list.Add(MapInstructor(reader));
        return list;
    }

    public async Task<InstructorReadDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand($"{StaffSelectSql} AND u.user_id = @id LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("id", id);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return null;

        var dto = MapInstructor(reader);
        if (_currentUser.IsAdmin || _currentUser.IsStudent ||
            (_currentUser.IsInstructor && string.Equals(_currentUser.UserId, dto.UserId, StringComparison.OrdinalIgnoreCase)))
            return dto;

        throw new ForbiddenException("You are not allowed to view this instructor.");
    }

    public async Task<InstructorReadDto> CreateAsync(CreateInstructorDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can create instructors.");

        var userId = $"EMP{Random.Shared.Next(250000, 999999)}";
        var parts = dto.FullName.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        var fn = parts[0];
        var ln = parts.Length > 1 ? parts[1] : "Staff";
        var hash = BCrypt.Net.BCrypt.HashPassword(dto.Password);

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            await using (var cmd = new NpgsqlCommand(@"
                INSERT INTO users (user_id, role, first_name, last_name, personal_email, university_email, password_hash)
                VALUES (@uid, 'Professor'::user_role_type, @fn, @ln, @pemail, @uemail, @hash);", conn, tx))
            {
                cmd.Parameters.AddWithValue("uid", userId);
                cmd.Parameters.AddWithValue("fn", fn);
                cmd.Parameters.AddWithValue("ln", ln);
                cmd.Parameters.AddWithValue("pemail", $"{userId.ToLowerInvariant()}@gmail.com");
                cmd.Parameters.AddWithValue("uemail", dto.Email);
                cmd.Parameters.AddWithValue("hash", hash);
                await cmd.ExecuteNonQueryAsync(cancellationToken);
            }

            if (!string.IsNullOrWhiteSpace(dto.OfficeLocation))
            {
                await using var advCmd = new NpgsqlCommand(@"
                    INSERT INTO advisors (advisor_id, department, office_room)
                    VALUES (@uid, @dept, @office);", conn, tx);
                advCmd.Parameters.AddWithValue("uid", userId);
                advCmd.Parameters.AddWithValue("dept", dto.Department);
                advCmd.Parameters.AddWithValue("office", dto.OfficeLocation);
                await advCmd.ExecuteNonQueryAsync(cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        return (await GetByIdAsync(userId, cancellationToken))!;
    }

    public async Task<InstructorReadDto?> UpdateAsync(string id, UpdateInstructorDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !string.Equals(_currentUser.UserId, id, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("You can only update your own instructor profile.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using (var checkCmd = new NpgsqlCommand("SELECT COUNT(*) FROM users WHERE user_id = @id;", conn))
        {
            checkCmd.Parameters.AddWithValue("id", id);
            if (Convert.ToInt64(await checkCmd.ExecuteScalarAsync(cancellationToken)) == 0)
                return null;
        }

        if (!string.IsNullOrWhiteSpace(dto.FullName))
        {
            var parts = dto.FullName.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
            await using var cmd = new NpgsqlCommand("UPDATE users SET first_name = @fn, last_name = @ln WHERE user_id = @id;", conn);
            cmd.Parameters.AddWithValue("fn", parts[0]);
            cmd.Parameters.AddWithValue("ln", parts.Length > 1 ? parts[1] : "");
            cmd.Parameters.AddWithValue("id", id);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        if (!string.IsNullOrWhiteSpace(dto.Department) || !string.IsNullOrWhiteSpace(dto.OfficeLocation))
        {
            await using var upsertCmd = new NpgsqlCommand(@"
                INSERT INTO advisors (advisor_id, department, office_room)
                VALUES (@id, @dept, @office)
                ON CONFLICT (advisor_id) DO UPDATE
                SET department = COALESCE(NULLIF(@dept, ''), advisors.department),
                    office_room = COALESCE(NULLIF(@office, ''), advisors.office_room);", conn);
            upsertCmd.Parameters.AddWithValue("id", id);
            upsertCmd.Parameters.AddWithValue("dept", dto.Department ?? "Computer Engineering");
            upsertCmd.Parameters.AddWithValue("office", dto.OfficeLocation ?? "TBD");
            await upsertCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return await GetByIdAsync(id, cancellationToken);
    }

    public async Task DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can delete instructors.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using (var hasCmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM course_offerings WHERE professor_id = @id OR instructor_id = @id;", conn))
        {
            hasCmd.Parameters.AddWithValue("id", id);
            if (Convert.ToInt64(await hasCmd.ExecuteScalarAsync(cancellationToken)) > 0)
                throw new BadRequestException("Cannot delete an instructor assigned to course offerings.");
        }

        await using var delCmd = new NpgsqlCommand("DELETE FROM users WHERE user_id = @id;", conn);
        delCmd.Parameters.AddWithValue("id", id);
        if (await delCmd.ExecuteNonQueryAsync(cancellationToken) == 0)
            throw new NotFoundException("Instructor not found.");
    }

    public async Task<IReadOnlyList<CourseReadDto>> GetCoursesAsync(string instructorId, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && !string.Equals(_currentUser.UserId, instructorId, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("You can only view courses for your own account.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT DISTINCT c.course_code, c.course_title, c.description, c.credit_hours,
                   c.course_type::text, c.recommended_term, c.department,
                   o.professor_id, pu.first_name || ' ' || pu.last_name AS prof_name
            FROM course_offerings o
            JOIN courses c ON c.course_code = o.course_code
            JOIN academic_semesters s ON s.semester_id = o.semester_id AND s.is_current = TRUE
            JOIN users pu ON pu.user_id = o.professor_id
            WHERE o.professor_id = @id OR o.instructor_id = @id
            ORDER BY c.course_code;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("id", instructorId);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<CourseReadDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            var code = reader.GetString(0);
            list.Add(new CourseReadDto
            {
                Id = code,
                Code = code,
                Title = reader.GetString(1),
                Description = reader.IsDBNull(2) ? null : reader.GetString(2),
                CreditHours = reader.GetInt32(3),
                CourseType = reader.GetString(4),
                RecommendedTerm = reader.GetString(5),
                Department = reader.GetString(6),
                InstructorId = reader.GetString(7),
                InstructorName = reader.GetString(8)
            });
        }
        return list;
    }

    private static InstructorReadDto MapInstructor(NpgsqlDataReader r)
    {
        var uid = r.GetString(0);
        var rawRole = r.GetString(4);
        var role = rawRole == "Instructor" ? "Professor" : rawRole;
        var office = r.IsDBNull(6) ? null : r.GetString(6);
        return new InstructorReadDto
        {
            Id = uid,
            UserId = uid,
            FullName = $"{r.GetString(1)} {r.GetString(2)}".Trim(),
            Email = r.GetString(3),
            Role = role,
            Department = r.GetString(5),
            HireDate = r.IsDBNull(7) ? DateTime.UtcNow.Date : r.GetDateTime(7).Date,
            Profile = new InstructorProfileDto
            {
                Id = uid,
                OfficeLocation = office,
                Bio = $"{role} — {r.GetString(5)}"
            }
        };
    }
}
