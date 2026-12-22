using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Auth;

/// <summary>
/// Optional body for /api/auth/refresh. Browsers use the HttpOnly cookie instead;
/// the body is only for non-browser clients.
/// </summary>
public class RefreshTokenRequestDto
{
    [MaxLength(500)]
    public string? RefreshToken { get; set; }
}
