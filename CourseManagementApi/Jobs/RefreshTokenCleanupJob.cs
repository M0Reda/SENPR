using CourseManagementApi.Data;
using Npgsql;

namespace CourseManagementApi.Jobs;

public class RefreshTokenCleanupJob
{
    private readonly EduBotDb _db;
    private readonly ILogger<RefreshTokenCleanupJob> _logger;

    public RefreshTokenCleanupJob(EduBotDb db, ILogger<RefreshTokenCleanupJob> logger)
    {
        _db = db;
        _logger = logger;
    }

    public async Task ExecuteAsync()
    {
        await using var conn = await _db.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "DELETE FROM refresh_tokens WHERE expires_at < CURRENT_TIMESTAMP OR is_revoked = TRUE;", conn);
        var removed = await cmd.ExecuteNonQueryAsync();
        _logger.LogInformation("Refresh token cleanup removed {Count} tokens.", removed);
    }
}
