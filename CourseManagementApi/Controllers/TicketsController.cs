using CourseManagementApi.DTOs.Ticket;
using CourseManagementApi.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CourseManagementApi.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Admin,Advisor")]
public class TicketsController : ControllerBase
{
    private readonly ITicketService _ticketService;

    public TicketsController(ITicketService ticketService)
    {
        _ticketService = ticketService;
    }

    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<ScheduleTicketReadDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> List([FromQuery] string status = "PENDING", CancellationToken cancellationToken = default)
    {
        var items = await _ticketService.ListAsync(status, cancellationToken);
        return Ok(items);
    }

    [HttpPut("{id:int}")]
    [ProducesResponseType(typeof(ScheduleTicketReadDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> UpdateCourses(int id, [FromBody] UpdateTicketCoursesDto body, CancellationToken cancellationToken = default)
    {
        var updated = await _ticketService.UpdateCoursesAsync(id, body.CourseCodes, body.Note, cancellationToken);
        return Ok(updated);
    }

    [HttpPost("{id:int}/approve")]
    [ProducesResponseType(typeof(ScheduleTicketReadDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> Approve(int id, [FromBody] TicketDecisionDto? body, CancellationToken cancellationToken = default)
    {
        var updated = await _ticketService.ApproveAsync(id, body?.Note ?? string.Empty, cancellationToken);
        return Ok(updated);
    }

    [HttpPost("{id:int}/reject")]
    [ProducesResponseType(typeof(ScheduleTicketReadDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> Reject(int id, [FromBody] TicketDecisionDto? body, CancellationToken cancellationToken = default)
    {
        var updated = await _ticketService.RejectAsync(id, body?.Note ?? string.Empty, cancellationToken);
        return Ok(updated);
    }
}
