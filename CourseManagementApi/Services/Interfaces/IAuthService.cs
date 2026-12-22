using CourseManagementApi.DTOs.Auth;

namespace CourseManagementApi.Services.Interfaces;

public interface IAuthService
{
    Task<LoginResult> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default);
    Task<string?> RegisterAsync(RegisterRequestDto request, CancellationToken cancellationToken = default);
    Task<AuthResponseDto?> RefreshAsync(string refreshToken, CancellationToken cancellationToken = default);
    Task LogoutAsync(string? refreshToken, CancellationToken cancellationToken = default);
    Task RevokeAllTokensAsync(string userId, CancellationToken cancellationToken = default);
}
