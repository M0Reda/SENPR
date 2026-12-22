using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Notification;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class NotificationService : INotificationService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;

    public NotificationService(EduBotDb db, ICurrentUserService currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    private string RequireUser() =>
        _currentUser.UserId ?? throw new ForbiddenException("Authentication required.");

    public async Task NotifyAsync(string userId, string title, string message, string category = "General", CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await NotifyAsync(conn, null, userId, title, message, category, cancellationToken);
    }

    public async Task NotifyAsync(NpgsqlConnection conn, NpgsqlTransaction? tx, string userId, string title, string message, string category, CancellationToken cancellationToken = default)
    {
        await using var cmd = new NpgsqlCommand(@"
            INSERT INTO notifications (user_id, title, message, category)
            VALUES (@uid, @title, @msg, @cat);", conn, tx);
        cmd.Parameters.AddWithValue("uid", userId);
        cmd.Parameters.AddWithValue("title", title.Length > 120 ? title[..120] : title);
        cmd.Parameters.AddWithValue("msg", message.Length > 1000 ? message[..1000] : message);
        cmd.Parameters.AddWithValue("cat", category);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task<NotificationListDto> GetMineAsync(int take, CancellationToken cancellationToken = default)
    {
        var userId = RequireUser();
        take = Math.Clamp(take, 1, 100);
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        int unread;
        await using (var countCmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM notifications WHERE user_id = @uid AND is_read = FALSE;", conn))
        {
            countCmd.Parameters.AddWithValue("uid", userId);
            unread = Convert.ToInt32(await countCmd.ExecuteScalarAsync(cancellationToken));
        }

        await using var cmd = new NpgsqlCommand(@"
            SELECT notification_id, title, message, category, is_read, created_at
            FROM notifications WHERE user_id = @uid
            ORDER BY created_at DESC LIMIT @take;", conn);
        cmd.Parameters.AddWithValue("uid", userId);
        cmd.Parameters.AddWithValue("take", take);

        var items = new List<NotificationDto>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            items.Add(new NotificationDto
            {
                Id = reader.GetInt64(0),
                Title = reader.GetString(1),
                Message = reader.GetString(2),
                Category = reader.GetString(3),
                IsRead = reader.GetBoolean(4),
                CreatedAt = reader.GetDateTime(5)
            });
        }
        return new NotificationListDto { UnreadCount = unread, Items = items };
    }

    public async Task<bool> MarkReadAsync(long id, CancellationToken cancellationToken = default)
    {
        var userId = RequireUser();
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        // The user_id check means nobody can mark someone else's notification.
        await using var cmd = new NpgsqlCommand(
            "UPDATE notifications SET is_read = TRUE WHERE notification_id = @id AND user_id = @uid;", conn);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("uid", userId);
        return await cmd.ExecuteNonQueryAsync(cancellationToken) > 0;
    }

    public async Task<int> MarkAllReadAsync(CancellationToken cancellationToken = default)
    {
        var userId = RequireUser();
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(
            "UPDATE notifications SET is_read = TRUE WHERE user_id = @uid AND is_read = FALSE;", conn);
        cmd.Parameters.AddWithValue("uid", userId);
        return await cmd.ExecuteNonQueryAsync(cancellationToken);
    }
}
