using System.Net;
using Hangfire.Dashboard;

namespace CourseManagementApi.Hangfire;

/// <summary>
/// The Hangfire dashboard can trigger and delete jobs, so it is only served
/// in the Development environment and only to requests from this machine.
/// (File name kept from the original project; the class used to allow everyone.)
/// </summary>
public sealed class HangfireLocalOnlyAuthorizationFilter : IDashboardAuthorizationFilter
{
    private readonly bool _isDevelopment;

    public HangfireLocalOnlyAuthorizationFilter(bool isDevelopment)
    {
        _isDevelopment = isDevelopment;
    }

    public bool Authorize(DashboardContext context)
    {
        if (!_isDevelopment)
            return false;

        var remote = context.GetHttpContext().Connection.RemoteIpAddress;
        return remote != null && IPAddress.IsLoopback(remote);
    }
}
