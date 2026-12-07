using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Auth;

public class LoginRequestDto
{
    private string _email = string.Empty;

    public string Email
    {
        get => string.IsNullOrWhiteSpace(_email) ? Username : _email;
        set => _email = value;
    }

    public string Username { get; set; } = string.Empty;

    [Required]
    [MinLength(6)]
    [MaxLength(100)]
    public string Password { get; set; } = string.Empty;
}
