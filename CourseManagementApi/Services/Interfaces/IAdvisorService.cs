using CourseManagementApi.DTOs.Advisor;

namespace CourseManagementApi.Services.Interfaces;

public interface IAdvisorService
{
    Task<IReadOnlyList<AdviseeDto>> GetMyAdviseesAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<AdvisingTicketDto>> GetTicketsAsync(CancellationToken cancellationToken = default);
    Task<AdvisingTicketDto> CreateTicketFromBotAsync(CreateTicketDto dto, CancellationToken cancellationToken = default);
    Task<AdvisingTicketDto?> DecideTicketAsync(string ticketId, DecideTicketDto dto, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<StudentHoldDto>> GetHoldsAsync(CancellationToken cancellationToken = default);
    Task<StudentHoldDto?> ResolveHoldAsync(int holdId, CancellationToken cancellationToken = default);
}
