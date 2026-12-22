using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Admin;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class SecurityLogService : ISecurityLogService
{
    private readonly EduBotDb _db;
    private readonly IHttpContextAccessor _http;
    private readonly ILogger<SecurityLogService> _logger;

    public SecurityLogService(EduBotDb db, IHttpContextAccessor http, ILogger<SecurityLogService> logger)
    {
        _db = db;
        _http = http;
        _logger = logger;
    }

    public async Task LogAsync(string? userId, string eventType, string? detail = null, CancellationToken cancellationToken = default)
    {
        var ctx = _http.HttpContext;
        var ip = ctx?.Connection.RemoteIpAddress?.ToString();
        var agent = ctx?.Request.Headers.UserAgent.ToString();
        if (agent is { Length: > 300 }) agent = agent[..300];
        if (detail is { Length: > 500 }) detail = detail[..500];
        if (userId is { Length: > 20 }) userId = userId[..20];

        try
        {
            await using var conn = await _db.OpenConnectionAsync(cancellationToken);
            await using var cmd = new NpgsqlCommand(@"
                INSERT INTO security_events (user_id, event_type, detail, ip_address, user_agent)
                VALUES (@uid, @type, @detail, @ip, @ua);", conn);
            cmd.Parameters.AddWithValue("uid", (object?)userId ?? DBNull.Value);
            cmd.Parameters.AddWithValue("type", eventType);
            cmd.Parameters.AddWithValue("detail", (object?)detail ?? DBNull.Value);
            cmd.Parameters.AddWithValue("ip", (object?)ip ?? DBNull.Value);
            cmd.Parameters.AddWithValue("ua", string.IsNullOrEmpty(agent) ? DBNull.Value : agent);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            // Logging must never break the request that triggered it.
            _logger.LogWarning(ex, "Could not write security event {EventType}", eventType);
        }
    }

    public async Task<PagedResult<SecurityEventDto>> GetEventsAsync(SecurityEventQuery query, CancellationToken cancellationToken = default)
    {
        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        var where = new List<string>();
        var parameters = new List<NpgsqlParameter>();
        if (!string.IsNullOrWhiteSpace(query.UserId))
        {
            where.Add("LOWER(user_id) = LOWER(@uid)");
            parameters.Add(new NpgsqlParameter("uid", query.UserId.Trim()));
        }
        if (!string.IsNullOrWhiteSpace(query.EventType))
        {
            where.Add("event_type = @type");
            parameters.Add(new NpgsqlParameter("type", query.EventType.Trim().ToUpperInvariant()));
        }
        var whereSql = where.Count > 0 ? "WHERE " + string.Join(" AND ", where) : "";

        int total;
        await using (var countCmd = new NpgsqlCommand($"SELECT COUNT(*) FROM security_events {whereSql};", conn))
        {
            foreach (var p in parameters) countCmd.Parameters.Add(p.Clone());
            total = Convert.ToInt32(await countCmd.ExecuteScalarAsync(cancellationToken));
        }

        await using var cmd = new NpgsqlCommand($@"
            SELECT event_id, user_id, event_type, detail, ip_address, created_at
            FROM security_events {whereSql}
            ORDER BY created_at DESC
            LIMIT @limit OFFSET @offset;", conn);
        foreach (var p in parameters) cmd.Parameters.Add(p.Clone());
        cmd.Parameters.AddWithValue("limit", query.PageSize);
        cmd.Parameters.AddWithValue("offset", (query.Page - 1) * query.PageSize);

        var items = new List<SecurityEventDto>();
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            items.Add(new SecurityEventDto
            {
                Id = reader.GetInt64(0),
                UserId = reader.IsDBNull(1) ? null : reader.GetString(1),
                EventType = reader.GetString(2),
                Detail = reader.IsDBNull(3) ? null : reader.GetString(3),
                IpAddress = reader.IsDBNull(4) ? null : reader.GetString(4),
                CreatedAt = reader.GetDateTime(5)
            });
        }

        return new PagedResult<SecurityEventDto> { Items = items, Page = query.Page, PageSize = query.PageSize, TotalCount = total };
    }
}
