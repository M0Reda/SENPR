namespace CourseManagementApi.DTOs.Notification;

public class NotificationDto
{
    public long Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string Category { get; set; } = "General";
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class NotificationListDto
{
    public int UnreadCount { get; set; }
    public IReadOnlyList<NotificationDto> Items { get; set; } = Array.Empty<NotificationDto>();
}
