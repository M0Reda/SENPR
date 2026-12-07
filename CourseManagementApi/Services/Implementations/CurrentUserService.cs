using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using CourseManagementApi.Enums;
using CourseManagementApi.Services.Interfaces;

namespace CourseManagementApi.Services.Implementations;

public class CurrentUserService : ICurrentUserService
{
    private readonly IHttpContextAccessor _httpContextAccessor;

    public CurrentUserService(IHttpContextAccessor httpContextAccessor)
    {
        _httpContextAccessor = httpContextAccessor;
    }

    private ClaimsPrincipal? Principal => _httpContextAccessor.HttpContext?.User;

    public bool IsAuthenticated => Principal?.Identity?.IsAuthenticated ?? false;

    public string? UserId
    {
        get
        {
            return Principal?.FindFirstValue(ClaimTypes.NameIdentifier)
                ?? Principal?.FindFirstValue(JwtRegisteredClaimNames.Sub)
                ?? Principal?.FindFirstValue("user_id");
        }
    }

    public UserRole? Role
    {
        get
        {
            var roleClaims = Principal?.FindAll(ClaimTypes.Role).Select(c => c.Value)
                ?? Enumerable.Empty<string>();
            foreach (var r in roleClaims)
            {
                if (Enum.TryParse<UserRole>(r, true, out var role))
                    return role;
            }
            var single = Principal?.FindFirstValue("role") ?? Principal?.FindFirstValue(ClaimTypes.Role);
            return single != null && Enum.TryParse<UserRole>(single, true, out var res) ? res : null;
        }
    }

    public bool IsAdmin => Role == UserRole.Admin;
    public bool IsInstructor => Role is UserRole.Instructor or UserRole.Professor or UserRole.Advisor;
    public bool IsStudent => Role == UserRole.Student;
}
