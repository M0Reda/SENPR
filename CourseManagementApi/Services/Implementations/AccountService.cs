using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Account;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Helpers;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class AccountService : IAccountService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;
    private readonly IAuthService _auth;
    private readonly ISecurityLogService _securityLog;
    private readonly INotificationService _notifications;

    public AccountService(EduBotDb db, ICurrentUserService currentUser, IAuthService auth,
        ISecurityLogService securityLog, INotificationService notifications)
    {
        _db = db;
        _currentUser = currentUser;
        _auth = auth;
        _securityLog = securityLog;
        _notifications = notifications;
    }

    private string RequireUser() =>
        _currentUser.UserId ?? throw new ForbiddenException("Authentication required.");

    public async Task<AccountProfileDto> GetMyProfileAsync(CancellationToken cancellationToken = default)
    {
        var userId = RequireUser();
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(@"
            SELECT user_id, first_name, last_name, role::text, university_email, personal_email, account_status,
                   must_change_password, last_login_at, password_changed_at, created_at
            FROM users WHERE user_id = @uid;", conn);
        cmd.Parameters.AddWithValue("uid", userId);

        await using var r = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await r.ReadAsync(cancellationToken))
            throw new NotFoundException("Account not found.");

        var rawRole = r.GetString(3);
        return new AccountProfileDto
        {
            Id = r.GetString(0),
            FirstName = r.GetString(1),
            LastName = r.GetString(2),
            Role = rawRole == "Instructor" ? "Professor" : rawRole,
            UniversityEmail = r.GetString(4),
            PersonalEmail = r.GetString(5),
            Status = r.GetString(6),
            MustChangePassword = r.GetBoolean(7),
            LastLoginAt = r.IsDBNull(8) ? null : r.GetDateTime(8),
            PasswordChangedAt = r.IsDBNull(9) ? null : r.GetDateTime(9),
            CreatedAt = r.IsDBNull(10) ? null : r.GetDateTime(10)
        };
    }

    public async Task<AccountProfileDto> UpdateMyProfileAsync(UpdateProfileDto dto, CancellationToken cancellationToken = default)
    {
        var userId = RequireUser();
        var email = dto.PersonalEmail.Trim().ToLowerInvariant();
        await using (var conn = await _db.OpenConnectionAsync(cancellationToken))
        {
            await using (var dup = new NpgsqlCommand(
                "SELECT COUNT(*) FROM users WHERE LOWER(personal_email) = @e AND user_id <> @uid;", conn))
            {
                dup.Parameters.AddWithValue("e", email);
                dup.Parameters.AddWithValue("uid", userId);
                if (Convert.ToInt64(await dup.ExecuteScalarAsync(cancellationToken)) > 0)
                    throw new BadRequestException("That email is already used by another account.");
            }

            await using var cmd = new NpgsqlCommand(
                "UPDATE users SET personal_email = @e, updated_at = CURRENT_TIMESTAMP WHERE user_id = @uid;", conn);
            cmd.Parameters.AddWithValue("e", email);
            cmd.Parameters.AddWithValue("uid", userId);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        await _securityLog.LogAsync(userId, SecurityEvents.ProfileUpdated, "Personal email changed", cancellationToken);
        return await GetMyProfileAsync(cancellationToken);
    }

    public async Task<string?> ChangePasswordAsync(ChangePasswordDto dto, CancellationToken cancellationToken = default)
    {
        var userId = RequireUser();
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        string hash;
        await using (var get = new NpgsqlCommand("SELECT password_hash FROM users WHERE user_id = @uid;", conn))
        {
            get.Parameters.AddWithValue("uid", userId);
            hash = (await get.ExecuteScalarAsync(cancellationToken))?.ToString()
                   ?? throw new NotFoundException("Account not found.");
        }

        bool currentOk;
        try { currentOk = BCrypt.Net.BCrypt.Verify(dto.CurrentPassword, hash); }
        catch { currentOk = false; }
        if (!currentOk)
            return "Your current password is incorrect.";

        if (dto.CurrentPassword == dto.NewPassword)
            return "The new password must be different from the current one.";

        await using (var upd = new NpgsqlCommand(@"
            UPDATE users SET password_hash = @hash, must_change_password = FALSE,
                             password_changed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = @uid;", conn))
        {
            upd.Parameters.AddWithValue("hash", BCrypt.Net.BCrypt.HashPassword(dto.NewPassword));
            upd.Parameters.AddWithValue("uid", userId);
            await upd.ExecuteNonQueryAsync(cancellationToken);
        }

        // Sign out every other device that still holds a refresh token.
        await _auth.RevokeAllTokensAsync(userId, cancellationToken);
        await _securityLog.LogAsync(userId, SecurityEvents.PasswordChanged, null, cancellationToken);
        await _notifications.NotifyAsync(userId, "Password changed",
            "Your password was changed and all other sessions were signed out. If this wasn't you, contact the administration immediately.",
            "Security", cancellationToken);
        return null;
    }
}
