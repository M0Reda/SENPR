using CourseManagementApi.DTOs.Notification;
using Npgsql;

namespace CourseManagementApi.Services.Interfaces;

public interface INotificationService
{
    Task NotifyAsync(string userId, string title, string message, string category = "General", CancellationToken cancellationToken = default);
    Task NotifyAsync(NpgsqlConnection conn, NpgsqlTransaction? tx, string userId, string title, string message, string category, CancellationToken cancellationToken = default);
    Task<NotificationListDto> GetMineAsync(int take, CancellationToken cancellationToken = default);
    Task<bool> MarkReadAsync(long id, CancellationToken cancellationToken = default);
    Task<int> MarkAllReadAsync(CancellationToken cancellationToken = default);
}
