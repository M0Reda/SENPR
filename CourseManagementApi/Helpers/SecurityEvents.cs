namespace CourseManagementApi.Helpers;

/// <summary>Event names written to the security_events table.</summary>
public static class SecurityEvents
{
    public const string LoginSuccess = "LOGIN_SUCCESS";
    public const string LoginFailed = "LOGIN_FAILED";
    public const string AccountLocked = "ACCOUNT_LOCKED";
    public const string LoginBlocked = "LOGIN_BLOCKED";
    public const string Logout = "LOGOUT";
    public const string Registered = "REGISTERED";
    public const string PasswordChanged = "PASSWORD_CHANGED";
    public const string PasswordReset = "PASSWORD_RESET";
    public const string UserCreated = "USER_CREATED";
    public const string UserStatusChanged = "USER_STATUS_CHANGED";
    public const string TokenReuse = "REFRESH_TOKEN_REUSE";
    public const string ProfileUpdated = "PROFILE_UPDATED";
}
