namespace CourseManagementApi.DTOs.Enrollment;

public class EnrollmentReadDto
{
    public string Id { get; set; } = string.Empty;
    public string StudentId { get; set; } = string.Empty;
    public string StudentName { get; set; } = string.Empty;
    public string CourseId { get; set; } = string.Empty;
    public string CourseTitle { get; set; } = string.Empty;
    public string CourseCode { get; set; } = string.Empty;
    public string SemesterId { get; set; } = string.Empty;
    public decimal? SeventhWeekScore { get; set; }
    public decimal? TwelfthWeekScore { get; set; }
    public decimal? PrefinalScore { get; set; }
    public decimal? FinalExamScore { get; set; }
    public decimal? Grade { get; set; }
    public string? LetterGrade { get; set; }
    public int AttendanceAbsenceCount { get; set; }
}
