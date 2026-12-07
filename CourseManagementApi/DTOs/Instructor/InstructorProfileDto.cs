namespace CourseManagementApi.DTOs.Instructor;

public class InstructorProfileDto
{
    public string Id { get; set; } = string.Empty;
    public string? Bio { get; set; }
    public string? OfficeLocation { get; set; }
    public string? PhoneNumber { get; set; }
}
