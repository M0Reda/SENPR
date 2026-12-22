using CourseManagementApi.DTOs.Admin;

namespace CourseManagementApi.Services.Interfaces;

public interface ISecurityLogService
{
    Task LogAsync(string? userId, string eventType, string? detail = null, CancellationToken cancellationToken = default);
    Task<PagedResult<SecurityEventDto>> GetEventsAsync(SecurityEventQuery query, CancellationToken cancellationToken = default);
}
