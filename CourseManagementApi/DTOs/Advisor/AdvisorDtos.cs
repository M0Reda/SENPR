using System.ComponentModel.DataAnnotations;

namespace CourseManagementApi.DTOs.Advisor;

public class AdviseeDto
{
    public string Id { get; set; } = string.Empty;
    public string UniversityId { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Major { get; set; } = string.Empty;
    public int CurrentSemesterLevel { get; set; }
    public int TotalCreditsCompleted { get; set; }
    public decimal? Gpa { get; set; }
    public string StandingStatus { get; set; } = string.Empty;
    public int ConsecutiveProbationWarnings { get; set; }
    public string EnrollmentPhase { get; set; } = string.Empty;
    public int ActiveHoldsCount { get; set; }
    public int OpenTicketsCount { get; set; }
}

public class TicketMessageDto
{
    public int TurnNo { get; set; }
    public string Role { get; set; } = string.Empty;
    public string MessageText { get; set; } = string.Empty;
    public DateTime SentAt { get; set; }
}

public class AdvisingTicketDto
{
    public string TicketId { get; set; } = string.Empty;
    public string StudentId { get; set; } = string.Empty;
    public string StudentName { get; set; } = string.Empty;
    public decimal? StudentGpa { get; set; }
    public string StudentStanding { get; set; } = string.Empty;
    public string IntentCategory { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Priority { get; set; } = string.Empty; // Normal | High | Urgent (Difficulty)
    public string AssignedTo { get; set; } = string.Empty;
    public string AcademicTerm { get; set; } = string.Empty;
    public string? DecisionNote { get; set; }
    public DateTime CreatedAt { get; set; }
    public List<TicketMessageDto> Messages { get; set; } = new();
}

public class CreateTicketDto
{
    [Required]
    [MaxLength(60)]
    public string IntentCategory { get; set; } = "General Advising Escalation";

    [Required]
    [MinLength(3)]
    public string Message { get; set; } = string.Empty;

    public string Priority { get; set; } = "High"; // Normal | High | Urgent
}

public class DecideTicketDto
{
    [Required]
    public string Decision { get; set; } = "Approved"; // Approved | Disagreed

    [MaxLength(1000)]
    public string? Note { get; set; }
}

public class StudentHoldDto
{
    public int HoldId { get; set; }
    public string StudentId { get; set; } = string.Empty;
    public string StudentName { get; set; } = string.Empty;
    public string HoldType { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public bool BlocksRegistration { get; set; }
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ResolvedAt { get; set; }
}
