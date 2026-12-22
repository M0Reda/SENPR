using CourseManagementApi.DTOs.Admin;
using CourseManagementApi.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CourseManagementApi.Controllers;

/// <summary>Administrator-only account management and security log.</summary>
[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Admin")]
public class AdminController : ControllerBase
{
    private readonly IAdminUserService _users;
    private readonly ISecurityLogService _securityLog;

    public AdminController(IAdminUserService users, ISecurityLogService securityLog)
    {
        _users = users;
        _securityLog = securityLog;
    }

    [HttpGet("stats")]
    [ProducesResponseType(typeof(AdminStatsDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> Stats(CancellationToken cancellationToken) =>
        Ok(await _users.GetStatsAsync(cancellationToken));

    [HttpGet("users")]
    [ProducesResponseType(typeof(PagedResult<AdminUserDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> Users([FromQuery] UserQuery query, CancellationToken cancellationToken) =>
        Ok(await _users.SearchAsync(query, cancellationToken));

    [HttpPost("users")]
    [ProducesResponseType(typeof(CreatedUserDto), StatusCodes.Status201Created)]
    public async Task<IActionResult> CreateUser([FromBody] CreateUserDto dto, CancellationToken cancellationToken) =>
        StatusCode(StatusCodes.Status201Created, await _users.CreateAsync(dto, cancellationToken));

    [HttpPut("users/{id}/status")]
    [ProducesResponseType(typeof(AdminUserDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> SetStatus(string id, [FromBody] UpdateUserStatusDto dto, CancellationToken cancellationToken)
    {
        var user = await _users.SetStatusAsync(id, dto.Status, cancellationToken);
        return user == null ? NotFound(new { message = "User not found." }) : Ok(user);
    }

    [HttpPost("users/{id}/reset-password")]
    [ProducesResponseType(typeof(ResetPasswordResultDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> ResetPassword(string id, CancellationToken cancellationToken)
    {
        var result = await _users.ResetPasswordAsync(id, cancellationToken);
        return result == null ? NotFound(new { message = "User not found." }) : Ok(result);
    }

    [HttpPost("users/{id}/unlock")]
    [ProducesResponseType(typeof(AdminUserDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> Unlock(string id, CancellationToken cancellationToken)
    {
        var user = await _users.UnlockAsync(id, cancellationToken);
        return user == null ? NotFound(new { message = "User not found." }) : Ok(user);
    }

    [HttpGet("security-events")]
    [ProducesResponseType(typeof(PagedResult<SecurityEventDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> SecurityEvents([FromQuery] SecurityEventQuery query, CancellationToken cancellationToken) =>
        Ok(await _securityLog.GetEventsAsync(query, cancellationToken));
}
