namespace CourseManagementApi.DTOs.Ticket;

public class TicketCourseDto
{
    public string Code { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public int CreditHours { get; set; }
}

public class ScheduleTicketReadDto
{
    public int Id { get; set; }
    public string StudentId { get; set; } = string.Empty;
    public string StudentName { get; set; } = string.Empty;
    public string AdvisorId { get; set; } = string.Empty;
    public string Term { get; set; } = string.Empty;
    public List<TicketCourseDto> Courses { get; set; } = new();
    public int CreditHours { get; set; }
    public string Priority { get; set; } = string.Empty;
    public string DangerLevel { get; set; } = string.Empty;
    public List<string> Reasons { get; set; } = new();
    public string Status { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime? DecidedAt { get; set; }
    public string? DecidedBy { get; set; }
    public string DecisionNote { get; set; } = string.Empty;
}

public class TicketDecisionDto
{
    public string Note { get; set; } = string.Empty;
}

public class UpdateTicketCoursesDto
{
    public List<string> CourseCodes { get; set; } = new();
    public string Note { get; set; } = string.Empty;
}
