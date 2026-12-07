using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Enrollment;

public class UpdateEnrollmentDto
{
    [Range(0, 100)]
    public decimal? Grade { get; set; }

    [Range(0, 30)]
    public decimal? SeventhWeekScore { get; set; }

    [Range(0, 20)]
    public decimal? TwelfthWeekScore { get; set; }

    [Range(0, 10)]
    public decimal? PrefinalScore { get; set; }

    [Range(0, 40)]
    public decimal? FinalExamScore { get; set; }
}
