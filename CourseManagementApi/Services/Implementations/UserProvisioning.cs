using CourseManagementApi.Enums;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

/// <summary>Shared logic for inserting a user (and their role-specific row) used by sign-up and by admins.</summary>
internal static class UserProvisioning
{
    public static (string First, string Last) SplitName(string fullName, string fallback)
    {
        var name = string.IsNullOrWhiteSpace(fullName) ? fallback : fullName.Trim();
        var parts = name.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        var first = parts.Length > 0 ? parts[0] : name;
        var last = parts.Length > 1 ? parts[1] : "User";
        return (first.Length > 50 ? first[..50] : first, last.Length > 50 ? last[..50] : last);
    }

    public static string DefaultUniversityEmail(string userId, UserRole role) =>
        role == UserRole.Student
            ? $"{userId.ToLowerInvariant()}@student.aast.edu"
            : $"{userId.ToLowerInvariant()}@aast.edu";

    public static async Task<bool> ExistsAsync(NpgsqlConnection conn, string userId, string uniEmail, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM users WHERE LOWER(user_id) = LOWER(@uid) OR LOWER(university_email) = LOWER(@email);", conn);
        cmd.Parameters.AddWithValue("uid", userId);
        cmd.Parameters.AddWithValue("email", uniEmail);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(ct)) > 0;
    }

    public static async Task InsertAsync(
        NpgsqlConnection conn,
        NpgsqlTransaction tx,
        string userId,
        UserRole role,
        string firstName,
        string lastName,
        string uniEmail,
        string passwordHash,
        bool mustChangePassword,
        string? major,
        string? department,
        CancellationToken ct)
    {
        if (role == UserRole.Instructor)
            role = UserRole.Professor;

        await using (var cmd = new NpgsqlCommand(@"
            INSERT INTO users (user_id, role, first_name, last_name, personal_email, university_email, password_hash,
                               is_email_activated, account_status, must_change_password, password_changed_at)
            VALUES (@uid, @role::user_role_type, @fn, @ln, @pemail, @uemail, @hash, TRUE, 'Active', @mcp, CURRENT_TIMESTAMP);", conn, tx))
        {
            cmd.Parameters.AddWithValue("uid", userId);
            cmd.Parameters.AddWithValue("role", role.ToString());
            cmd.Parameters.AddWithValue("fn", firstName);
            cmd.Parameters.AddWithValue("ln", lastName);
            cmd.Parameters.AddWithValue("pemail", $"{userId.ToLowerInvariant()}.personal@gmail.com");
            cmd.Parameters.AddWithValue("uemail", uniEmail.ToLowerInvariant());
            cmd.Parameters.AddWithValue("hash", passwordHash);
            cmd.Parameters.AddWithValue("mcp", mustChangePassword);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        if (role == UserRole.Student)
        {
            // Assign the advisor with the fewest advisees instead of always the first one.
            string advisorId;
            await using (var advCmd = new NpgsqlCommand(@"
                SELECT a.advisor_id FROM advisors a
                JOIN users u ON u.user_id = a.advisor_id
                LEFT JOIN students s ON s.advisor_id = a.advisor_id
                WHERE u.role::text = 'Advisor'
                GROUP BY a.advisor_id
                ORDER BY COUNT(s.student_id), a.advisor_id
                LIMIT 1;", conn, tx))
            {
                advisorId = (await advCmd.ExecuteScalarAsync(ct))?.ToString()
                    ?? throw new InvalidOperationException("No advisors exist in database.");
            }

            string? currentSem;
            await using (var semCmd = new NpgsqlCommand("SELECT semester_id FROM academic_semesters WHERE is_current = TRUE LIMIT 1;", conn, tx))
            {
                currentSem = (await semCmd.ExecuteScalarAsync(ct))?.ToString();
            }

            await using var studCmd = new NpgsqlCommand(@"
                INSERT INTO students (student_id, major, current_semester_level, total_credits_completed, gpa, standing_status,
                                      consecutive_probation_warnings, enrollment_phase, advisor_id, intake_semester_id)
                VALUES (@sid, @major, 1, 0, NULL, 'Good', 0, 'Freshman', @adv, @sem);", conn, tx);
            studCmd.Parameters.AddWithValue("sid", userId);
            studCmd.Parameters.AddWithValue("major", string.IsNullOrWhiteSpace(major) ? "Computer Engineering" : major.Trim());
            studCmd.Parameters.AddWithValue("adv", advisorId);
            studCmd.Parameters.AddWithValue("sem", (object?)currentSem ?? DBNull.Value);
            await studCmd.ExecuteNonQueryAsync(ct);
        }
        else if (role == UserRole.Advisor || (role == UserRole.Professor && !string.IsNullOrWhiteSpace(department)))
        {
            await using var advCmd = new NpgsqlCommand(@"
                INSERT INTO advisors (advisor_id, department, office_room, max_advisees)
                VALUES (@aid, @dept, 'Building C - Room 100', 150);", conn, tx);
            advCmd.Parameters.AddWithValue("aid", userId);
            advCmd.Parameters.AddWithValue("dept", string.IsNullOrWhiteSpace(department) ? "Computer Engineering" : department.Trim());
            await advCmd.ExecuteNonQueryAsync(ct);
        }
    }
}
