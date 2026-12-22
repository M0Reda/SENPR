using System.ComponentModel.DataAnnotations;
using CourseManagementApi.Helpers;

namespace CourseManagementApi.DTOs.Account;

public class AccountProfileDto
{
    public string Id { get; set; } = string.Empty;
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string FullName => $"{FirstName} {LastName}".Trim();
    public string Role { get; set; } = string.Empty;
    public string UniversityEmail { get; set; } = string.Empty;
    public string PersonalEmail { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public bool MustChangePassword { get; set; }
    public DateTime? LastLoginAt { get; set; }
    public DateTime? PasswordChangedAt { get; set; }
    public DateTime? CreatedAt { get; set; }
}

public class UpdateProfileDto
{
    [Required, EmailAddress, MaxLength(120)]
    public string PersonalEmail { get; set; } = string.Empty;
}

public class ChangePasswordDto
{
    [Required, MaxLength(100)]
    public string CurrentPassword { get; set; } = string.Empty;

    [Required, StrongPassword]
    public string NewPassword { get; set; } = string.Empty;
}
