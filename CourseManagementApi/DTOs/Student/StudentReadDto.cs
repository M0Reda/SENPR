namespace CourseManagementApi.DTOs.Student;

public class StudentReadDto
{
    public string Id { get; set; } = string.Empty;
    public string UserId { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string UniversityId { get; set; } = string.Empty;
    public string Major { get; set; } = string.Empty;
    public string Level { get; set; } = string.Empty;
    public int CurrentSemesterLevel { get; set; }
    public int TotalCreditsCompleted { get; set; }
    public decimal? Gpa { get; set; }
    public string StandingStatus { get; set; } = string.Empty;
    public string EnrollmentPhase { get; set; } = string.Empty;
    public string AdvisorId { get; set; } = string.Empty;
    public string AdvisorName { get; set; } = string.Empty;
}
