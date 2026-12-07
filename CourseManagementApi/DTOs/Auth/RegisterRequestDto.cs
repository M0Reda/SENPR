using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Auth;

public class RegisterRequestDto
{
    public string? Username { get; set; }
    public string? Email { get; set; }

    [Required]
    [MinLength(6)]
    public string Password { get; set; } = string.Empty;

    public string Role { get; set; } = "Student";
    public string? FullName { get; set; }
    public string? Major { get; set; }
    public string? DepartmentId { get; set; }
}
