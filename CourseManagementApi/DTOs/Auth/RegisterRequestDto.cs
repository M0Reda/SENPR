using System.ComponentModel.DataAnnotations;
using CourseManagementApi.Helpers;

namespace CourseManagementApi.DTOs.Auth;

/// <summary>
/// Public self-registration. It always creates a <b>Student</b> account:
/// staff and admin accounts can only be created by an administrator.
/// </summary>
public class RegisterRequestDto
{
    [Required, RegularExpression("^[A-Za-z0-9._-]{3,20}$", ErrorMessage = "University ID must be 3–20 letters, numbers, dots, dashes or underscores.")]
    public string Username { get; set; } = string.Empty;

    [Required, StrongPassword]
    public string Password { get; set; } = string.Empty;

    [Required, MaxLength(100)]
    public string FullName { get; set; } = string.Empty;

    [MaxLength(80)]
    public string? Major { get; set; }
}
