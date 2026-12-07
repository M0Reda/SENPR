namespace CourseManagementApi.DTOs.Course;

public class CoursePrerequisiteDto
{
    public string CourseCode { get; set; } = string.Empty;
    public string PrereqCourseCode { get; set; } = string.Empty;
    public string MinGrade { get; set; } = "D";
}
