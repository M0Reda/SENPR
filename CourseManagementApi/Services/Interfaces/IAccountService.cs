using CourseManagementApi.DTOs.Account;

namespace CourseManagementApi.Services.Interfaces;

public interface IAccountService
{
    Task<AccountProfileDto> GetMyProfileAsync(CancellationToken cancellationToken = default);
    Task<AccountProfileDto> UpdateMyProfileAsync(UpdateProfileDto dto, CancellationToken cancellationToken = default);
    /// <summary>Returns an error message, or null on success.</summary>
    Task<string?> ChangePasswordAsync(ChangePasswordDto dto, CancellationToken cancellationToken = default);
}
