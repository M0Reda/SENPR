using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Auth;

public class LoginRequestDto
{
    private string _email = string.Empty;

    /// <summary>University email (optional alternative to Username).</summary>
    [MaxLength(120)]
    public string Email
    {
        get => string.IsNullOrWhiteSpace(_email) ? Username : _email;
        set => _email = value;
    }

    /// <summary>University ID or university email.</summary>
    [MaxLength(120)]
    public string Username { get; set; } = string.Empty;

    [Required]
    [MaxLength(100)]
    public string Password { get; set; } = string.Empty;
}
