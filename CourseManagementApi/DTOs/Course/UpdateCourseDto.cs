using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Course;

public class UpdateCourseDto
{
    [MinLength(3)]
    [MaxLength(120)]
    public string? Title { get; set; }

    [MinLength(2)]
    [MaxLength(15)]
    public string? Code { get; set; }

    [MaxLength(4000)]
    public string? Description { get; set; }

    [Range(0, 6)]
    public int? CreditHours { get; set; }

    public string? CourseType { get; set; }
    public string? RecommendedTerm { get; set; }
    public string? Department { get; set; }
    public string? InstructorId { get; set; }
}
