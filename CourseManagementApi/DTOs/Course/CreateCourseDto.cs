using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Course;

public class CreateCourseDto
{
    [Required]
    [MinLength(3)]
    [MaxLength(120)]
    public string Title { get; set; } = string.Empty;

    [Required]
    [MinLength(2)]
    [MaxLength(15)]
    public string Code { get; set; } = string.Empty;

    [MaxLength(4000)]
    public string? Description { get; set; }

    [Required]
    [Range(0, 6)]
    public int CreditHours { get; set; }

    public string CourseType { get; set; } = "Required";
    public string RecommendedTerm { get; set; } = "1";
    public string Department { get; set; } = "Computer Engineering";
    public string? InstructorId { get; set; }
}
