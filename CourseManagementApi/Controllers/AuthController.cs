using CourseManagementApi.DTOs.Auth;
using CourseManagementApi.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CourseManagementApi.Controllers;

[ApiController]
[Route("api/[controller]")]
[EnableRateLimiting("auth")]
public class AuthController : ControllerBase
{
    public const string RefreshCookieName = "cm_refresh";
    private readonly IAuthService _authService;

    public AuthController(IAuthService authService)
    {
        _authService = authService;
    }

    [AllowAnonymous]
    [HttpPost("login")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status423Locked)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<IActionResult> Login([FromBody] LoginRequestDto request, CancellationToken cancellationToken)
    {
        var result = await _authService.LoginAsync(request, cancellationToken);
        if (result.Auth == null)
            return StatusCode(result.StatusCode, new { message = result.Error });

        SetRefreshCookie(result.Auth);
        return Ok(result.Auth);
    }

    /// <summary>Self-registration. Always creates a Student account.</summary>
    [AllowAnonymous]
    [HttpPost("register")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> Register([FromBody] RegisterRequestDto request, CancellationToken cancellationToken)
    {
        var error = await _authService.RegisterAsync(request, cancellationToken);
        if (error != null)
            return BadRequest(new { message = error });

        return StatusCode(StatusCodes.Status201Created, new { message = "Account created. You can now sign in." });
    }

    /// <summary>Issues a new access token using the HttpOnly refresh cookie (rotates the refresh token).</summary>
    [AllowAnonymous]
    [HttpPost("refresh")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Refresh([FromBody] RefreshTokenRequestDto? request, CancellationToken cancellationToken)
    {
        var token = Request.Cookies[RefreshCookieName] ?? request?.RefreshToken;
        var result = token == null ? null : await _authService.RefreshAsync(token, cancellationToken);
        if (result == null)
        {
            ClearRefreshCookie();
            return Unauthorized(new { message = "Your session has expired. Please sign in again." });
        }

        SetRefreshCookie(result);
        return Ok(result);
    }

    [AllowAnonymous]
    [HttpPost("logout")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        await _authService.LogoutAsync(Request.Cookies[RefreshCookieName], cancellationToken);
        ClearRefreshCookie();
        return NoContent();
    }

    private CookieOptions CookieOptions(DateTimeOffset? expires) => new()
    {
        HttpOnly = true,                 // not readable from JavaScript
        Secure = Request.IsHttps,        // HTTPS-only whenever the site runs on HTTPS
        SameSite = SameSiteMode.Strict,  // never sent on cross-site requests (CSRF protection)
        Path = "/api/auth",              // only sent to the auth endpoints
        Expires = expires,
        IsEssential = true
    };

    private void SetRefreshCookie(AuthResponseDto auth) =>
        Response.Cookies.Append(RefreshCookieName, auth.RefreshToken, CookieOptions(auth.RefreshTokenExpiresAt));

    private void ClearRefreshCookie() =>
        Response.Cookies.Delete(RefreshCookieName, CookieOptions(null));
}
