using System.ComponentModel.DataAnnotations;
using CourseManagementApi.Helpers;

namespace CourseManagementApi.DTOs.Admin;

public class PagedResult<T>
{
    public IReadOnlyList<T> Items { get; set; } = Array.Empty<T>();
    public int Page { get; set; }
    public int PageSize { get; set; }
    public int TotalCount { get; set; }
    public int TotalPages => PageSize == 0 ? 0 : (int)Math.Ceiling(TotalCount / (double)PageSize);
}

public class UserQuery
{
    [MaxLength(100)] public string? Search { get; set; }
    [MaxLength(20)] public string? Role { get; set; }
    [MaxLength(30)] public string? Status { get; set; }
    [Range(1, 100000)] public int Page { get; set; } = 1;
    [Range(5, 100)] public int PageSize { get; set; } = 20;
}

public class AdminUserDto
{
    public string Id { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public bool IsLocked { get; set; }
    public bool MustChangePassword { get; set; }
    public DateTime? LastLoginAt { get; set; }
    public DateTime? CreatedAt { get; set; }
}

public class CreateUserDto
{
    [Required, RegularExpression("^[A-Za-z0-9._-]{3,20}$", ErrorMessage = "ID must be 3–20 letters, numbers, dots, dashes or underscores.")]
    public string UserId { get; set; } = string.Empty;

    [Required, MaxLength(100)]
    public string FullName { get; set; } = string.Empty;

    [Required, RegularExpression("^(Admin|Advisor|Professor|Student)$", ErrorMessage = "Unknown role.")]
    public string Role { get; set; } = "Student";

    [EmailAddress, MaxLength(120)]
    public string? Email { get; set; }

    [MaxLength(80)] public string? Major { get; set; }
    [MaxLength(80)] public string? Department { get; set; }
}

public class CreatedUserDto
{
    public AdminUserDto User { get; set; } = null!;
    /// <summary>One-time temporary password. The user must change it on first login.</summary>
    public string TemporaryPassword { get; set; } = string.Empty;
}

public class UpdateUserStatusDto
{
    [Required, RegularExpression("^(Active|Suspended)$", ErrorMessage = "Status must be Active or Suspended.")]
    public string Status { get; set; } = "Active";
}

public class ResetPasswordResultDto
{
    public string UserId { get; set; } = string.Empty;
    public string TemporaryPassword { get; set; } = string.Empty;
}

public class SecurityEventQuery
{
    [MaxLength(20)] public string? UserId { get; set; }
    [MaxLength(40)] public string? EventType { get; set; }
    [Range(1, 100000)] public int Page { get; set; } = 1;
    [Range(5, 100)] public int PageSize { get; set; } = 25;
}

public class SecurityEventDto
{
    public long Id { get; set; }
    public string? UserId { get; set; }
    public string EventType { get; set; } = string.Empty;
    public string? Detail { get; set; }
    public string? IpAddress { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class AdminStatsDto
{
    public int TotalUsers { get; set; }
    public int Students { get; set; }
    public int Staff { get; set; }
    public int SuspendedUsers { get; set; }
    public int LockedUsers { get; set; }
    public int LoginsLast24h { get; set; }
    public int FailedLoginsLast24h { get; set; }
}
