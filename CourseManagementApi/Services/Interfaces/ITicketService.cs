using CourseManagementApi.DTOs.Ticket;

namespace CourseManagementApi.Services.Interfaces;

public interface ITicketService
{
    Task<IReadOnlyList<ScheduleTicketReadDto>> ListAsync(string status = "PENDING", CancellationToken cancellationToken = default);
    Task<ScheduleTicketReadDto> UpdateCoursesAsync(int ticketId, IReadOnlyList<string> courseCodes, string note = "", CancellationToken cancellationToken = default);
    Task<ScheduleTicketReadDto> ApproveAsync(int ticketId, string note = "", CancellationToken cancellationToken = default);
    Task<ScheduleTicketReadDto> RejectAsync(int ticketId, string note = "", CancellationToken cancellationToken = default);
}
