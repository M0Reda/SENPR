using CourseManagementApi.DTOs.Account;
using CourseManagementApi.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CourseManagementApi.Controllers;

/// <summary>The signed-in user's own account: profile and password.</summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class AccountController : ControllerBase
{
    private readonly IAccountService _account;
    private readonly IAuthService _auth;

    public AccountController(IAccountService account, IAuthService auth)
    {
        _account = account;
        _auth = auth;
    }

    [HttpGet("me")]
    [ProducesResponseType(typeof(AccountProfileDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> Me(CancellationToken cancellationToken) =>
        Ok(await _account.GetMyProfileAsync(cancellationToken));

    [HttpPut("me")]
    [ProducesResponseType(typeof(AccountProfileDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> UpdateMe([FromBody] UpdateProfileDto dto, CancellationToken cancellationToken) =>
        Ok(await _account.UpdateMyProfileAsync(dto, cancellationToken));

    [HttpPost("change-password")]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordDto dto, CancellationToken cancellationToken)
    {
        var error = await _account.ChangePasswordAsync(dto, cancellationToken);
        if (error != null)
            return BadRequest(new { message = error });

        Response.Cookies.Delete(AuthController.RefreshCookieName, new CookieOptions { Path = "/api/auth" });
        return NoContent();
    }
}
