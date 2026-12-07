using CourseManagementApi.DTOs.Enrollment;

namespace CourseManagementApi.Services.Interfaces;

public interface IEnrollmentService
{
    Task<IReadOnlyList<EnrollmentReadDto>> GetAllAsync(CancellationToken cancellationToken = default);
    Task<EnrollmentReadDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default);
    Task<EnrollmentReadDto> CreateAsync(CreateEnrollmentDto dto, CancellationToken cancellationToken = default);
    Task<EnrollmentReadDto?> UpdateAsync(string id, UpdateEnrollmentDto dto, CancellationToken cancellationToken = default);
    Task DeleteAsync(string id, CancellationToken cancellationToken = default);
}
