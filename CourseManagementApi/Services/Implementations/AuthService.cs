using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Auth;
using CourseManagementApi.DTOs.User;
using CourseManagementApi.Enums;
using CourseManagementApi.Helpers;
using CourseManagementApi.Services.Interfaces;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class AuthService : IAuthService
{
    private readonly EduBotDb _db;
    private readonly JwtSettings _jwt;

    public AuthService(EduBotDb db, IOptions<JwtSettings> jwtOptions)
    {
        _db = db;
        _jwt = jwtOptions.Value;
    }

    public async Task<AuthResponseDto?> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default)
    {
        var identifier = (string.IsNullOrWhiteSpace(request.Username) ? request.Email : request.Username).Trim();
        if (string.IsNullOrWhiteSpace(identifier))
            return null;

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT user_id, role::text, first_name, last_name, university_email, password_hash
            FROM users
            WHERE LOWER(user_id) = LOWER(@id)
            LIMIT 1;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("id", identifier);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return null;

        var userId = reader.GetString(0);
        var role = reader.GetString(1);
        var fullName = $"{reader.GetString(2)} {reader.GetString(3)}".Trim();
        var email = reader.GetString(4);
        var passwordHash = reader.GetString(5);

        await reader.CloseAsync();

        bool valid;
        try
        {
            valid = BCrypt.Net.BCrypt.Verify(request.Password, passwordHash);
        }
        catch
        {
            valid = false;
        }

        if (!valid)
            return null;

        await using (var updateCmd = new NpgsqlCommand("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE user_id = @uid;", conn))
        {
            updateCmd.Parameters.AddWithValue("uid", userId);
            await updateCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return await BuildAuthResponseAsync(conn, userId, fullName, email, role, cancellationToken);
    }

    public async Task<AuthResponseDto?> RegisterAsync(RegisterRequestDto request, CancellationToken cancellationToken = default)
    {
        var rawIdentifier = (string.IsNullOrWhiteSpace(request.Email) ? request.Username : request.Email)?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(rawIdentifier))
            return null;

        if (!Enum.TryParse<UserRole>(request.Role, true, out var roleEnum))
            roleEnum = UserRole.Student;

        var roleStr = roleEnum.ToString();
        var userId = rawIdentifier.Contains('@')
            ? rawIdentifier.Split('@')[0].ToUpperInvariant()
            : rawIdentifier;
        if (userId.Length > 20) userId = userId[..20];

        var uniEmail = rawIdentifier.Contains('@')
            ? rawIdentifier.ToLowerInvariant()
            : roleEnum == UserRole.Student
                ? $"{userId.ToLowerInvariant()}@student.aast.edu"
                : $"{userId.ToLowerInvariant()}@aast.edu";

        var personalEmail = $"{userId.ToLowerInvariant()}.personal@gmail.com";

        var fullName = string.IsNullOrWhiteSpace(request.FullName) ? userId : request.FullName.Trim();
        var nameParts = fullName.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        var firstName = nameParts.Length > 0 ? nameParts[0] : fullName;
        var lastName = nameParts.Length > 1 ? nameParts[1] : "User";
        if (firstName.Length > 50) firstName = firstName[..50];
        if (lastName.Length > 50) lastName = lastName[..50];

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        // Check duplicates
        await using (var dupCmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM users WHERE LOWER(user_id) = LOWER(@uid) OR LOWER(university_email) = LOWER(@email);", conn))
        {
            dupCmd.Parameters.AddWithValue("uid", userId);
            dupCmd.Parameters.AddWithValue("email", uniEmail);
            if (Convert.ToInt64(await dupCmd.ExecuteScalarAsync(cancellationToken)) > 0)
                return null;
        }

        var passwordHash = BCrypt.Net.BCrypt.HashPassword(request.Password);

        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            const string insertUserSql = @"
                INSERT INTO users (user_id, role, first_name, last_name, personal_email, university_email, password_hash, is_email_activated, account_status)
                VALUES (@uid, @role::user_role_type, @fn, @ln, @pemail, @uemail, @hash, TRUE, 'Active');";

            await using (var cmd = new NpgsqlCommand(insertUserSql, conn, tx))
            {
                cmd.Parameters.AddWithValue("uid", userId);
                cmd.Parameters.AddWithValue("role", roleStr);
                cmd.Parameters.AddWithValue("fn", firstName);
                cmd.Parameters.AddWithValue("ln", lastName);
                cmd.Parameters.AddWithValue("pemail", personalEmail);
                cmd.Parameters.AddWithValue("uemail", uniEmail);
                cmd.Parameters.AddWithValue("hash", passwordHash);
                await cmd.ExecuteNonQueryAsync(cancellationToken);
            }

            if (roleEnum == UserRole.Student)
            {
                // Pick an existing advisor and current semester
                string advisorId;
                await using (var advCmd = new NpgsqlCommand("SELECT advisor_id FROM advisors LIMIT 1;", conn, tx))
                {
                    advisorId = (await advCmd.ExecuteScalarAsync(cancellationToken))?.ToString()
                        ?? throw new InvalidOperationException("No advisors exist in database.");
                }

                string? currentSem;
                await using (var semCmd = new NpgsqlCommand("SELECT semester_id FROM academic_semesters WHERE is_current = TRUE LIMIT 1;", conn, tx))
                {
                    currentSem = (await semCmd.ExecuteScalarAsync(cancellationToken))?.ToString();
                }

                const string insertStudentSql = @"
                    INSERT INTO students (student_id, major, current_semester_level, total_credits_completed, gpa, standing_status, consecutive_probation_warnings, enrollment_phase, advisor_id, intake_semester_id)
                    VALUES (@sid, @major, 1, 0, NULL, 'Good', 0, 'Freshman', @adv, @sem);";

                await using var studCmd = new NpgsqlCommand(insertStudentSql, conn, tx);
                studCmd.Parameters.AddWithValue("sid", userId);
                studCmd.Parameters.AddWithValue("major", string.IsNullOrWhiteSpace(request.Major) ? "Computer Engineering" : request.Major.Trim());
                studCmd.Parameters.AddWithValue("adv", advisorId);
                studCmd.Parameters.AddWithValue("sem", (object?)currentSem ?? DBNull.Value);
                await studCmd.ExecuteNonQueryAsync(cancellationToken);
            }
            else if (roleEnum == UserRole.Advisor)
            {
                const string insertAdvisorSql = @"
                    INSERT INTO advisors (advisor_id, department, office_room, max_advisees)
                    VALUES (@aid, @dept, 'Building C - Room 100', 150);";

                await using var advCmd = new NpgsqlCommand(insertAdvisorSql, conn, tx);
                advCmd.Parameters.AddWithValue("aid", userId);
                advCmd.Parameters.AddWithValue("dept", string.IsNullOrWhiteSpace(request.DepartmentId) ? "Computer Engineering" : request.DepartmentId.Trim());
                await advCmd.ExecuteNonQueryAsync(cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        return await BuildAuthResponseAsync(conn, userId, fullName, uniEmail, roleStr, cancellationToken);
    }

    public async Task<AuthResponseDto?> RefreshAsync(RefreshTokenRequestDto request, CancellationToken cancellationToken = default)
    {
        var tokenInput = request.RefreshToken.Trim();
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        const string sql = @"
            SELECT rt.id, rt.user_id, rt.is_revoked, rt.expires_at,
                   u.first_name, u.last_name, u.university_email, u.role::text
            FROM refresh_tokens rt
            JOIN users u ON u.user_id = rt.user_id
            WHERE rt.token = @token
            LIMIT 1;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("token", tokenInput);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return null;

        var rtId = reader.GetGuid(0);
        var userId = reader.GetString(1);
        var isRevoked = reader.GetBoolean(2);
        var expiresAt = reader.GetDateTime(3);
        var fullName = $"{reader.GetString(4)} {reader.GetString(5)}".Trim();
        var email = reader.GetString(6);
        var role = reader.GetString(7);
        await reader.CloseAsync();

        if (isRevoked || expiresAt <= DateTime.UtcNow)
            return null;

        await using (var revokeCmd = new NpgsqlCommand("UPDATE refresh_tokens SET is_revoked = TRUE WHERE id = @id;", conn))
        {
            revokeCmd.Parameters.AddWithValue("id", rtId);
            await revokeCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return await BuildAuthResponseAsync(conn, userId, fullName, email, role, cancellationToken);
    }

    private async Task<AuthResponseDto> BuildAuthResponseAsync(
        NpgsqlConnection conn,
        string userId,
        string fullName,
        string email,
        string role,
        CancellationToken cancellationToken)
    {
        var accessExpires = DateTime.UtcNow.AddMinutes(_jwt.AccessTokenExpirationMinutes);
        var accessToken = CreateAccessToken(userId, fullName, email, role, accessExpires);

        var refreshPlain = Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
        const string insertRtSql = @"
            INSERT INTO refresh_tokens (id, user_id, token, expires_at, is_revoked, created_at)
            VALUES (@id, @uid, @token, @exp, FALSE, CURRENT_TIMESTAMP);";

        await using (var cmd = new NpgsqlCommand(insertRtSql, conn))
        {
            cmd.Parameters.AddWithValue("id", Guid.NewGuid());
            cmd.Parameters.AddWithValue("uid", userId);
            cmd.Parameters.AddWithValue("token", refreshPlain);
            cmd.Parameters.AddWithValue("exp", DateTime.UtcNow.AddDays(_jwt.RefreshTokenExpirationDays));
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return new AuthResponseDto
        {
            AccessToken = accessToken,
            RefreshToken = refreshPlain,
            AccessTokenExpiresAt = accessExpires,
            User = new UserReadDto
            {
                Id = userId,
                FullName = fullName,
                Email = email,
                Role = role
            }
        };
    }

    private string CreateAccessToken(string userId, string fullName, string email, string role, DateTime expiresUtc)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_jwt.SecretKey));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, userId),
            new(JwtRegisteredClaimNames.Email, email),
            new(ClaimTypes.NameIdentifier, userId),
            new(ClaimTypes.Email, email),
            new(ClaimTypes.Role, role),
            new("FullName", fullName),
            new("role", role)
        };

        var token = new JwtSecurityToken(
            issuer: _jwt.Issuer,
            audience: _jwt.Audience,
            claims: claims,
            notBefore: DateTime.UtcNow,
            expires: expiresUtc,
            signingCredentials: creds);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
