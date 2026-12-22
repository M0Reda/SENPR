using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Admin;
using CourseManagementApi.Enums;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Helpers;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class AdminUserService : IAdminUserService
{
    private const string UserColumns = @"
        user_id, first_name || ' ' || last_name, university_email, role::text, account_status,
        (lockout_until IS NOT NULL AND lockout_until > CURRENT_TIMESTAMP), must_change_password, last_login_at, created_at";

    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;
    private readonly IAuthService _auth;
    private readonly ISecurityLogService _securityLog;
    private readonly INotificationService _notifications;

    public AdminUserService(EduBotDb db, ICurrentUserService currentUser, IAuthService auth,
        ISecurityLogService securityLog, INotificationService notifications)
    {
        _db = db;
        _currentUser = currentUser;
        _auth = auth;
        _securityLog = securityLog;
        _notifications = notifications;
    }

    // Defence in depth: the controller already requires the Admin role.
    private string RequireAdmin()
    {
        if (!_currentUser.IsAdmin || _currentUser.UserId == null)
            throw new ForbiddenException("Only administrators can manage user accounts.");
        return _currentUser.UserId;
    }

    private static string NormalizeRole(string role) => role == "Instructor" ? "Professor" : role;

    private static AdminUserDto Read(NpgsqlDataReader r) => new()
    {
        Id = r.GetString(0),
        FullName = r.GetString(1),
        Email = r.GetString(2),
        Role = NormalizeRole(r.GetString(3)),
        Status = r.GetString(4),
        IsLocked = r.GetBoolean(5),
        MustChangePassword = r.GetBoolean(6),
        LastLoginAt = r.IsDBNull(7) ? null : r.GetDateTime(7),
        CreatedAt = r.IsDBNull(8) ? null : r.GetDateTime(8)
    };

    private async Task<AdminUserDto?> GetAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"SELECT {UserColumns} FROM users WHERE user_id = @uid;", conn);
        cmd.Parameters.AddWithValue("uid", userId);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? Read(r) : null;
    }

    public async Task<PagedResult<AdminUserDto>> SearchAsync(UserQuery query, CancellationToken cancellationToken = default)
    {
        RequireAdmin();
        var where = new List<string>();
        var ps = new List<NpgsqlParameter>();

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            where.Add(@"(user_id ILIKE @q OR university_email ILIKE @q OR (first_name || ' ' || last_name) ILIKE @q)");
            // Escape LIKE wildcards so the search text is matched literally.
            var escaped = query.Search.Trim().Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
            ps.Add(new NpgsqlParameter("q", $"%{escaped}%"));
        }
        if (!string.IsNullOrWhiteSpace(query.Role) && Enum.TryParse<UserRole>(query.Role, true, out var role))
        {
            if (role is UserRole.Professor or UserRole.Instructor)
            {
                where.Add("role::text IN ('Professor', 'Instructor')");
            }
            else
            {
                where.Add("role::text = @role");
                ps.Add(new NpgsqlParameter("role", role.ToString()));
            }
        }
        if (string.Equals(query.Status, "Locked", StringComparison.OrdinalIgnoreCase))
        {
            where.Add("lockout_until > CURRENT_TIMESTAMP");
        }
        else if (!string.IsNullOrWhiteSpace(query.Status))
        {
            where.Add("account_status = @status");
            ps.Add(new NpgsqlParameter("status", query.Status.Trim()));
        }

        var whereSql = where.Count > 0 ? "WHERE " + string.Join(" AND ", where) : "";
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        int total;
        await using (var count = new NpgsqlCommand($"SELECT COUNT(*) FROM users {whereSql};", conn))
        {
            foreach (var p in ps) count.Parameters.Add(p.Clone());
            total = Convert.ToInt32(await count.ExecuteScalarAsync(cancellationToken));
        }

        await using var cmd = new NpgsqlCommand($@"
            SELECT {UserColumns} FROM users {whereSql}
            ORDER BY CASE role::text WHEN 'Admin' THEN 0 WHEN 'Advisor' THEN 1 WHEN 'Professor' THEN 2 WHEN 'Instructor' THEN 3 ELSE 4 END,
                     user_id
            LIMIT @limit OFFSET @offset;", conn);
        foreach (var p in ps) cmd.Parameters.Add(p.Clone());
        cmd.Parameters.AddWithValue("limit", query.PageSize);
        cmd.Parameters.AddWithValue("offset", (query.Page - 1) * query.PageSize);

        var items = new List<AdminUserDto>();
        await using var r = await cmd.ExecuteReaderAsync(cancellationToken);
        while (await r.ReadAsync(cancellationToken))
            items.Add(Read(r));

        return new PagedResult<AdminUserDto> { Items = items, Page = query.Page, PageSize = query.PageSize, TotalCount = total };
    }

    public async Task<CreatedUserDto> CreateAsync(CreateUserDto dto, CancellationToken cancellationToken = default)
    {
        var adminId = RequireAdmin();
        var role = Enum.Parse<UserRole>(dto.Role, true);
        if (role == UserRole.Instructor)
            role = UserRole.Professor;
        var userId = dto.UserId.Trim();
        var uniEmail = string.IsNullOrWhiteSpace(dto.Email)
            ? UserProvisioning.DefaultUniversityEmail(userId, role)
            : dto.Email.Trim().ToLowerInvariant();
        var (first, last) = UserProvisioning.SplitName(dto.FullName, userId);
        var tempPassword = PasswordGenerator.Generate();

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        if (await UserProvisioning.ExistsAsync(conn, userId, uniEmail, cancellationToken))
            throw new BadRequestException("A user with this ID or email already exists.");

        await using (var tx = await conn.BeginTransactionAsync(cancellationToken))
        {
            try
            {
                await UserProvisioning.InsertAsync(conn, tx, userId, role, first, last, uniEmail,
                    BCrypt.Net.BCrypt.HashPassword(tempPassword), mustChangePassword: true, dto.Major, dto.Department, cancellationToken);
                await _notifications.NotifyAsync(conn, tx, userId, "Welcome to the portal",
                    $"An administrator created your {role} account. Please set your own password now.", "Account", cancellationToken);
                await tx.CommitAsync(cancellationToken);
            }
            catch
            {
                await tx.RollbackAsync(cancellationToken);
                throw;
            }
        }

        await _securityLog.LogAsync(userId, SecurityEvents.UserCreated, $"{role} account created by {adminId}", cancellationToken);
        return new CreatedUserDto
        {
            User = (await GetAsync(conn, userId, cancellationToken))!,
            TemporaryPassword = tempPassword
        };
    }

    public async Task<AdminUserDto?> SetStatusAsync(string userId, string status, CancellationToken cancellationToken = default)
    {
        var adminId = RequireAdmin();
        if (string.Equals(userId, adminId, StringComparison.OrdinalIgnoreCase) && status != "Active")
            throw new BadRequestException("You cannot suspend your own account.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using (var cmd = new NpgsqlCommand(
            "UPDATE users SET account_status = @s, updated_at = CURRENT_TIMESTAMP WHERE user_id = @uid;", conn))
        {
            cmd.Parameters.AddWithValue("s", status);
            cmd.Parameters.AddWithValue("uid", userId);
            if (await cmd.ExecuteNonQueryAsync(cancellationToken) == 0)
                return null;
        }

        if (status != "Active")
            await _auth.RevokeAllTokensAsync(userId, cancellationToken); // kick them out right away

        await _securityLog.LogAsync(userId, SecurityEvents.UserStatusChanged, $"Set to {status} by {adminId}", cancellationToken);
        return await GetAsync(conn, userId, cancellationToken);
    }

    public async Task<ResetPasswordResultDto?> ResetPasswordAsync(string userId, CancellationToken cancellationToken = default)
    {
        var adminId = RequireAdmin();
        var temp = PasswordGenerator.Generate();

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using (var cmd = new NpgsqlCommand(@"
            UPDATE users SET password_hash = @hash, must_change_password = TRUE, failed_login_attempts = 0,
                             lockout_until = NULL, password_changed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = @uid;", conn))
        {
            cmd.Parameters.AddWithValue("hash", BCrypt.Net.BCrypt.HashPassword(temp));
            cmd.Parameters.AddWithValue("uid", userId);
            if (await cmd.ExecuteNonQueryAsync(cancellationToken) == 0)
                return null;
        }

        await _auth.RevokeAllTokensAsync(userId, cancellationToken);
        await _securityLog.LogAsync(userId, SecurityEvents.PasswordReset, $"Reset by {adminId}", cancellationToken);
        await _notifications.NotifyAsync(userId, "Password reset",
            "An administrator reset your password. Please choose a new one.", "Security", cancellationToken);
        return new ResetPasswordResultDto { UserId = userId, TemporaryPassword = temp };
    }

    public async Task<AdminUserDto?> UnlockAsync(string userId, CancellationToken cancellationToken = default)
    {
        var adminId = RequireAdmin();
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using (var cmd = new NpgsqlCommand(
            "UPDATE users SET failed_login_attempts = 0, lockout_until = NULL WHERE user_id = @uid;", conn))
        {
            cmd.Parameters.AddWithValue("uid", userId);
            if (await cmd.ExecuteNonQueryAsync(cancellationToken) == 0)
                return null;
        }

        await _securityLog.LogAsync(userId, SecurityEvents.UserStatusChanged, $"Unlocked by {adminId}", cancellationToken);
        return await GetAsync(conn, userId, cancellationToken);
    }

    public async Task<AdminStatsDto> GetStatsAsync(CancellationToken cancellationToken = default)
    {
        RequireAdmin();
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(@"
            SELECT
                (SELECT COUNT(*) FROM users),
                (SELECT COUNT(*) FROM users WHERE role::text = 'Student'),
                (SELECT COUNT(*) FROM users WHERE role::text <> 'Student'),
                (SELECT COUNT(*) FROM users WHERE account_status <> 'Active'),
                (SELECT COUNT(*) FROM users WHERE lockout_until > CURRENT_TIMESTAMP),
                (SELECT COUNT(*) FROM security_events WHERE event_type = 'LOGIN_SUCCESS' AND created_at > CURRENT_TIMESTAMP - INTERVAL '24 hours'),
                (SELECT COUNT(*) FROM security_events WHERE event_type = 'LOGIN_FAILED' AND created_at > CURRENT_TIMESTAMP - INTERVAL '24 hours');", conn);
        await using var r = await cmd.ExecuteReaderAsync(cancellationToken);
        await r.ReadAsync(cancellationToken);
        return new AdminStatsDto
        {
            TotalUsers = (int)r.GetInt64(0),
            Students = (int)r.GetInt64(1),
            Staff = (int)r.GetInt64(2),
            SuspendedUsers = (int)r.GetInt64(3),
            LockedUsers = (int)r.GetInt64(4),
            LoginsLast24h = (int)r.GetInt64(5),
            FailedLoginsLast24h = (int)r.GetInt64(6)
        };
    }
}
