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
    public const int MaxFailedAttempts = 5;
    public const int LockoutMinutes = 15;
    private const string InvalidCredentials = "Invalid ID or password.";

    // Used to spend the same BCrypt time when the user does not exist (stops user enumeration by timing).
    private static readonly string DummyHash = BCrypt.Net.BCrypt.HashPassword("dummy-password-for-timing");

    private readonly EduBotDb _db;
    private readonly JwtSettings _jwt;
    private readonly ISecurityLogService _securityLog;
    private readonly INotificationService _notifications;

    public AuthService(EduBotDb db, IOptions<JwtSettings> jwtOptions, ISecurityLogService securityLog, INotificationService notifications)
    {
        _db = db;
        _jwt = jwtOptions.Value;
        _securityLog = securityLog;
        _notifications = notifications;
    }

    public async Task<LoginResult> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default)
    {
        var identifier = (string.IsNullOrWhiteSpace(request.Username) ? request.Email : request.Username)?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(identifier) || string.IsNullOrEmpty(request.Password))
            return LoginResult.Fail(InvalidCredentials);

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(@"
            SELECT user_id, role::text, first_name, last_name, university_email, password_hash,
                   account_status, failed_login_attempts, lockout_until, must_change_password
            FROM users
            WHERE LOWER(user_id) = LOWER(@id) OR LOWER(university_email) = LOWER(@id)
            LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("id", identifier);

        string userId, role, fullName, email, passwordHash, status;
        int failedAttempts;
        DateTime? lockoutUntil;
        bool mustChange;

        await using (var reader = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                await reader.CloseAsync();
                BCrypt.Net.BCrypt.Verify(request.Password, DummyHash);
                await _securityLog.LogAsync(null, SecurityEvents.LoginFailed, $"Unknown ID: {identifier}", cancellationToken);
                return LoginResult.Fail(InvalidCredentials);
            }

            userId = reader.GetString(0);
            role = reader.GetString(1);
            fullName = $"{reader.GetString(2)} {reader.GetString(3)}".Trim();
            email = reader.GetString(4);
            passwordHash = reader.GetString(5);
            status = reader.GetString(6);
            failedAttempts = reader.GetInt32(7);
            lockoutUntil = reader.IsDBNull(8) ? null : reader.GetDateTime(8);
            mustChange = reader.GetBoolean(9);
        }

        if (lockoutUntil.HasValue && lockoutUntil.Value > DateTime.UtcNow)
        {
            var minutes = (int)Math.Ceiling((lockoutUntil.Value - DateTime.UtcNow).TotalMinutes);
            await _securityLog.LogAsync(userId, SecurityEvents.LoginBlocked, "Login attempt while locked", cancellationToken);
            return LoginResult.Fail(
                $"Too many failed attempts. This account is locked — try again in {minutes} minute{(minutes == 1 ? "" : "s")}.",
                StatusCodes.Status423Locked);
        }

        bool valid;
        try { valid = BCrypt.Net.BCrypt.Verify(request.Password, passwordHash); }
        catch { valid = false; }

        if (!valid)
        {
            failedAttempts++;
            var locks = failedAttempts >= MaxFailedAttempts;
            await using (var upd = new NpgsqlCommand(@"
                UPDATE users SET failed_login_attempts = @n, lockout_until = @until WHERE user_id = @uid;", conn))
            {
                upd.Parameters.AddWithValue("n", locks ? 0 : failedAttempts);
                upd.Parameters.AddWithValue("until", locks ? DateTime.UtcNow.AddMinutes(LockoutMinutes) : DBNull.Value);
                upd.Parameters.AddWithValue("uid", userId);
                await upd.ExecuteNonQueryAsync(cancellationToken);
            }

            if (locks)
            {
                await _securityLog.LogAsync(userId, SecurityEvents.AccountLocked, $"Locked for {LockoutMinutes} minutes after {MaxFailedAttempts} failed attempts", cancellationToken);
                await _notifications.NotifyAsync(userId, "Account temporarily locked",
                    $"Your account was locked for {LockoutMinutes} minutes after {MaxFailedAttempts} failed sign-in attempts. If this wasn't you, change your password.",
                    "Security", cancellationToken);
                return LoginResult.Fail(
                    $"Too many failed attempts. This account is locked for {LockoutMinutes} minutes.",
                    StatusCodes.Status423Locked);
            }

            await _securityLog.LogAsync(userId, SecurityEvents.LoginFailed, $"Wrong password ({failedAttempts}/{MaxFailedAttempts})", cancellationToken);
            var left = MaxFailedAttempts - failedAttempts;
            return LoginResult.Fail(left <= 2
                ? $"{InvalidCredentials} {left} attempt{(left == 1 ? "" : "s")} left before the account is locked."
                : InvalidCredentials);
        }

        // Only revealed after a correct password, so it does not leak which accounts exist.
        if (!string.Equals(status, "Active", StringComparison.OrdinalIgnoreCase))
        {
            await _securityLog.LogAsync(userId, SecurityEvents.LoginBlocked, $"Account status: {status}", cancellationToken);
            return LoginResult.Fail("This account is suspended. Please contact the university administration.", StatusCodes.Status403Forbidden);
        }

        await using (var ok = new NpgsqlCommand(@"
            UPDATE users SET last_login_at = CURRENT_TIMESTAMP, failed_login_attempts = 0, lockout_until = NULL
            WHERE user_id = @uid;", conn))
        {
            ok.Parameters.AddWithValue("uid", userId);
            await ok.ExecuteNonQueryAsync(cancellationToken);
        }

        await _securityLog.LogAsync(userId, SecurityEvents.LoginSuccess, null, cancellationToken);
        return LoginResult.Ok(await BuildAuthResponseAsync(conn, userId, fullName, email, role, mustChange, cancellationToken));
    }

    public async Task<string?> RegisterAsync(RegisterRequestDto request, CancellationToken cancellationToken = default)
    {
        // Public sign-up can ONLY create students. Any "role" sent by the client is ignored.
        const UserRole role = UserRole.Student;
        var userId = request.Username.Trim();
        var uniEmail = UserProvisioning.DefaultUniversityEmail(userId, role);
        var (first, last) = UserProvisioning.SplitName(request.FullName, userId);

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        if (await UserProvisioning.ExistsAsync(conn, userId, uniEmail, cancellationToken))
            return "An account with this University ID already exists.";

        var hash = BCrypt.Net.BCrypt.HashPassword(request.Password);
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            await UserProvisioning.InsertAsync(conn, tx, userId, role, first, last, uniEmail, hash, false, request.Major, null, cancellationToken);
            await _notifications.NotifyAsync(conn, tx, userId, "Welcome to the portal",
                "Your student account is ready. You can view your courses, results and schedule from your dashboard.", "Account", cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        await _securityLog.LogAsync(userId, SecurityEvents.Registered, "Self-registered student", cancellationToken);
        return null;
    }

    public async Task<AuthResponseDto?> RefreshAsync(string refreshToken, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
            return null;

        var hash = TokenHasher.Hash(refreshToken.Trim());
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        await using var cmd = new NpgsqlCommand(@"
            SELECT rt.id, rt.user_id, rt.is_revoked, rt.expires_at,
                   u.first_name, u.last_name, u.university_email, u.role::text, u.account_status, u.must_change_password
            FROM refresh_tokens rt
            JOIN users u ON u.user_id = rt.user_id
            WHERE rt.token = @token
            LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("token", hash);

        Guid rtId;
        string userId, fullName, email, role, status;
        bool isRevoked, mustChange;
        DateTime expiresAt;
        await using (var reader = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
                return null;

            rtId = reader.GetGuid(0);
            userId = reader.GetString(1);
            isRevoked = reader.GetBoolean(2);
            expiresAt = reader.GetDateTime(3);
            fullName = $"{reader.GetString(4)} {reader.GetString(5)}".Trim();
            email = reader.GetString(6);
            role = reader.GetString(7);
            status = reader.GetString(8);
            mustChange = reader.GetBoolean(9);
        }

        if (isRevoked)
        {
            // A token that was already rotated is being replayed: assume it was stolen and end every session.
            await RevokeAllTokensAsync(userId, cancellationToken);
            await _securityLog.LogAsync(userId, SecurityEvents.TokenReuse, "Revoked refresh token was reused; all sessions ended", cancellationToken);
            return null;
        }

        if (expiresAt <= DateTime.UtcNow || !string.Equals(status, "Active", StringComparison.OrdinalIgnoreCase))
            return null;

        await using (var revokeCmd = new NpgsqlCommand("UPDATE refresh_tokens SET is_revoked = TRUE WHERE id = @id;", conn))
        {
            revokeCmd.Parameters.AddWithValue("id", rtId);
            await revokeCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return await BuildAuthResponseAsync(conn, userId, fullName, email, role, mustChange, cancellationToken);
    }

    public async Task LogoutAsync(string? refreshToken, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
            return;

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(
            "UPDATE refresh_tokens SET is_revoked = TRUE WHERE token = @token RETURNING user_id;", conn);
        cmd.Parameters.AddWithValue("token", TokenHasher.Hash(refreshToken.Trim()));
        var userId = (await cmd.ExecuteScalarAsync(cancellationToken))?.ToString();
        if (userId != null)
            await _securityLog.LogAsync(userId, SecurityEvents.Logout, null, cancellationToken);
    }

    public async Task RevokeAllTokensAsync(string userId, CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(
            "UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = @uid AND is_revoked = FALSE;", conn);
        cmd.Parameters.AddWithValue("uid", userId);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    private async Task<AuthResponseDto> BuildAuthResponseAsync(
        NpgsqlConnection conn,
        string userId,
        string fullName,
        string email,
        string role,
        bool mustChangePassword,
        CancellationToken cancellationToken)
    {
        if (role == "Instructor")
            role = "Professor";
        var accessExpires = DateTime.UtcNow.AddMinutes(_jwt.AccessTokenExpirationMinutes);
        var accessToken = CreateAccessToken(userId, fullName, email, role, accessExpires);

        var refreshPlain = Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
        var refreshExpires = DateTime.UtcNow.AddDays(_jwt.RefreshTokenExpirationDays);

        await using (var cmd = new NpgsqlCommand(@"
            INSERT INTO refresh_tokens (id, user_id, token, expires_at, is_revoked, created_at)
            VALUES (@id, @uid, @token, @exp, FALSE, CURRENT_TIMESTAMP);", conn))
        {
            cmd.Parameters.AddWithValue("id", Guid.NewGuid());
            cmd.Parameters.AddWithValue("uid", userId);
            cmd.Parameters.AddWithValue("token", TokenHasher.Hash(refreshPlain)); // only the hash is stored
            cmd.Parameters.AddWithValue("exp", refreshExpires);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return new AuthResponseDto
        {
            AccessToken = accessToken,
            RefreshToken = refreshPlain,
            RefreshTokenExpiresAt = refreshExpires,
            AccessTokenExpiresAt = accessExpires,
            MustChangePassword = mustChangePassword,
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
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString("N")),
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
