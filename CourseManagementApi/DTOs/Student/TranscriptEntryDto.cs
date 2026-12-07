namespace CourseManagementApi.DTOs.Student;

public class TranscriptEntryDto
{
    public string TranscriptId { get; set; } = string.Empty;
    public string CourseCode { get; set; } = string.Empty;
    public string CourseTitle { get; set; } = string.Empty;
    public int CreditHours { get; set; }
    public string SemesterTaken { get; set; } = string.Empty;
    public string TermSeason { get; set; } = string.Empty;
    public string AcademicYear { get; set; } = string.Empty;
    public int TermOrder { get; set; }
    public decimal? SeventhWeekScore { get; set; }
    public decimal? TwelfthWeekScore { get; set; }
    public decimal? PrefinalScore { get; set; }
    public decimal? FinalExamScore { get; set; }
    public decimal? TotalScore { get; set; }
    public string Grade { get; set; } = string.Empty;
    public decimal Points { get; set; }
    public string Status { get; set; } = string.Empty;
}
