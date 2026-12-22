using CourseManagementApi.DTOs.Admin;

namespace CourseManagementApi.Services.Interfaces;

public interface IAdminUserService
{
    Task<PagedResult<AdminUserDto>> SearchAsync(UserQuery query, CancellationToken cancellationToken = default);
    Task<CreatedUserDto> CreateAsync(CreateUserDto dto, CancellationToken cancellationToken = default);
    Task<AdminUserDto?> SetStatusAsync(string userId, string status, CancellationToken cancellationToken = default);
    Task<ResetPasswordResultDto?> ResetPasswordAsync(string userId, CancellationToken cancellationToken = default);
    Task<AdminUserDto?> UnlockAsync(string userId, CancellationToken cancellationToken = default);
    Task<AdminStatsDto> GetStatsAsync(CancellationToken cancellationToken = default);
}
