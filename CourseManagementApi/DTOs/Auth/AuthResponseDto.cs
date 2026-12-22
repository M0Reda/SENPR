using System.Text.Json.Serialization;
using CourseManagementApi.DTOs.User;

namespace CourseManagementApi.DTOs.Auth;

public class AuthResponseDto
{
    public string AccessToken { get; set; } = string.Empty;
    public string Token => AccessToken;

    /// <summary>
    /// Never sent in the JSON body: the controller puts it in an HttpOnly cookie
    /// so page scripts (and any XSS) cannot read it.
    /// </summary>
    [JsonIgnore]
    public string RefreshToken { get; set; } = string.Empty;

    [JsonIgnore]
    public DateTime RefreshTokenExpiresAt { get; set; }

    public DateTime AccessTokenExpiresAt { get; set; }
    public bool MustChangePassword { get; set; }
    public UserReadDto User { get; set; } = null!;
}

public class LoginResult
{
    public AuthResponseDto? Auth { get; init; }
    public string? Error { get; init; }
    public int StatusCode { get; init; } = StatusCodes.Status200OK;

    public static LoginResult Ok(AuthResponseDto auth) => new() { Auth = auth };
    public static LoginResult Fail(string error, int status = StatusCodes.Status401Unauthorized) => new() { Error = error, StatusCode = status };
}
