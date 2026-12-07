namespace CourseManagementApi.DTOs.Course;

public class CourseReadDto
{
    public string Id { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int CreditHours { get; set; }
    public string CourseType { get; set; } = "Required";
    public string RecommendedTerm { get; set; } = "1";
    public string Department { get; set; } = "Computer Engineering";
    public string? InstructorId { get; set; }
    public string? InstructorName { get; set; }
}
