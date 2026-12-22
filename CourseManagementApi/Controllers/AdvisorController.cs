using CourseManagementApi.DTOs.Advisor;
using CourseManagementApi.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CourseManagementApi.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class AdvisorController : ControllerBase
{
    private readonly IAdvisorService _advisorService;

    public AdvisorController(IAdvisorService advisorService)
    {
        _advisorService = advisorService;
    }

    [Authorize(Roles = "Admin,Advisor")]
    [HttpGet("advisees")]
    [ProducesResponseType(typeof(IReadOnlyList<AdviseeDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetMyAdvisees(CancellationToken cancellationToken)
    {
        var items = await _advisorService.GetMyAdviseesAsync(cancellationToken);
        return Ok(items);
    }

    [HttpGet("tickets")]
    [ProducesResponseType(typeof(IReadOnlyList<AdvisingTicketDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetTickets(CancellationToken cancellationToken)
    {
        var items = await _advisorService.GetTicketsAsync(cancellationToken);
        return Ok(items);
    }

    [Authorize(Roles = "Student")]
    [HttpPost("tickets")]
    [ProducesResponseType(typeof(AdvisingTicketDto), StatusCodes.Status201Created)]
    public async Task<IActionResult> CreateTicket([FromBody] CreateTicketDto dto, CancellationToken cancellationToken)
    {
        var created = await _advisorService.CreateTicketFromBotAsync(dto, cancellationToken);
        return StatusCode(StatusCodes.Status201Created, created);
    }

    [Authorize(Roles = "Admin,Advisor")]
    [HttpPut("tickets/{ticketId}/decide")]
    [ProducesResponseType(typeof(AdvisingTicketDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> DecideTicket(string ticketId, [FromBody] DecideTicketDto dto, CancellationToken cancellationToken)
    {
        var updated = await _advisorService.DecideTicketAsync(ticketId, dto, cancellationToken);
        if (updated == null)
            return NotFound(new { message = "Ticket not found." });

        return Ok(updated);
    }

    [Authorize(Roles = "Admin,Advisor")]
    [HttpGet("holds")]
    [ProducesResponseType(typeof(IReadOnlyList<StudentHoldDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetHolds(CancellationToken cancellationToken)
    {
        var items = await _advisorService.GetHoldsAsync(cancellationToken);
        return Ok(items);
    }

    [Authorize(Roles = "Admin,Advisor")]
    [HttpPut("holds/{holdId:int}/resolve")]
    [ProducesResponseType(typeof(StudentHoldDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> ResolveHold(int holdId, CancellationToken cancellationToken)
    {
        var updated = await _advisorService.ResolveHoldAsync(holdId, cancellationToken);
        if (updated == null)
            return NotFound(new { message = "Hold not found." });

        return Ok(updated);
    }
}
