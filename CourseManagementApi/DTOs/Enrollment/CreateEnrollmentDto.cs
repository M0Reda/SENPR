using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Enrollment;

public class CreateEnrollmentDto
{
    [Required]
    public string StudentId { get; set; } = string.Empty;

    [Required]
    public string CourseId { get; set; } = string.Empty;
}
