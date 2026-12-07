using CourseManagementApi.DTOs.Enrollment;
using CourseManagementApi.DTOs.Student;

namespace CourseManagementApi.Services.Interfaces;

public interface IStudentService
{
    Task<IReadOnlyList<StudentReadDto>> GetAllAsync(CancellationToken cancellationToken = default);
    Task<StudentReadDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default);
    Task<StudentReadDto> CreateAsync(CreateStudentDto dto, CancellationToken cancellationToken = default);
    Task<StudentReadDto?> UpdateAsync(string id, UpdateStudentDto dto, CancellationToken cancellationToken = default);
    Task DeleteAsync(string id, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<EnrollmentReadDto>> GetEnrollmentsAsync(string studentId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<TranscriptEntryDto>> GetTranscriptAsync(string studentId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<ScheduleEntryDto>> GetScheduleAsync(string studentId, CancellationToken cancellationToken = default);
}
