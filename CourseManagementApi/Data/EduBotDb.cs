using Npgsql;

namespace CourseManagementApi.Data;

public class EduBotDb
{
    private readonly NpgsqlDataSource _dataSource;

    public EduBotDb(NpgsqlDataSource dataSource)
    {
        _dataSource = dataSource;
    }

    public ValueTask<NpgsqlConnection> OpenConnectionAsync(CancellationToken cancellationToken = default)
        => _dataSource.OpenConnectionAsync(cancellationToken);

    public async Task EnsureInitializedAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = await OpenConnectionAsync(cancellationToken);

        // 1. Ensure refresh_tokens table exists for JWT refresh rotation
        const string createRefreshSql = @"
            CREATE TABLE IF NOT EXISTS refresh_tokens (
                id UUID PRIMARY KEY,
                user_id VARCHAR(20) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
                token VARCHAR(500) NOT NULL,
                expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
                is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_refresh_tokens_token ON refresh_tokens(token);
            CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);";

        await using (var cmd = new NpgsqlCommand(createRefreshSql, conn))
        {
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        // 1b. Ensure schedule_tickets table exists for advisor approval workflow
        const string createTicketsSql = @"
            CREATE TABLE IF NOT EXISTS schedule_tickets (
                id SERIAL PRIMARY KEY,
                student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
                advisor_id VARCHAR(20) NOT NULL REFERENCES advisors(advisor_id) ON DELETE RESTRICT,
                term VARCHAR(40) NOT NULL,
                courses_json JSONB NOT NULL,
                credit_hours INT NOT NULL,
                priority VARCHAR(10) NOT NULL,
                danger_level VARCHAR(20) NOT NULL,
                reasons_json JSONB NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
                created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                decided_at TIMESTAMP WITH TIME ZONE,
                decided_by VARCHAR(20),
                decision_note TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_schedule_tickets_advisor ON schedule_tickets(advisor_id, status);
            CREATE INDEX IF NOT EXISTS idx_schedule_tickets_student ON schedule_tickets(student_id, term, status);";

        await using (var ticketCmd = new NpgsqlCommand(createTicketsSql, conn))
        {
            await ticketCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        // 2. Replace placeholder seed hashes with real BCrypt hashes so seeded users can log in
        const string placeholderHash = "$2b$12$e8Y2bZ7QYV9vQ4mB1cZ0g.o7hH5kM6lK3pW1yT9xP8uQ0rS5vW2qK";
        const string brokenAdminHash = ".o7hH5kM6lK3pW1yT9xP8uQ0rS5vW2qK";

        await using var checkCmd = new NpgsqlCommand(
            "SELECT COUNT(*) FROM users WHERE password_hash IN (@p1, @p2);", conn);
        checkCmd.Parameters.AddWithValue("p1", placeholderHash);
        checkCmd.Parameters.AddWithValue("p2", brokenAdminHash);
        var needsUpdate = Convert.ToInt64(await checkCmd.ExecuteScalarAsync(cancellationToken)) > 0;

        if (needsUpdate)
        {
            var adminHash = BCrypt.Net.BCrypt.HashPassword("Admin123!");
            var staffHash = BCrypt.Net.BCrypt.HashPassword("Instructor123!");
            var studentHash = BCrypt.Net.BCrypt.HashPassword("Student123!");

            await UpdateRolePasswordsAsync(conn, "Admin", adminHash, placeholderHash, brokenAdminHash, cancellationToken);
            await UpdateRolePasswordsAsync(conn, "Advisor", staffHash, placeholderHash, brokenAdminHash, cancellationToken);
            await UpdateRolePasswordsAsync(conn, "Professor", staffHash, placeholderHash, brokenAdminHash, cancellationToken);
            await UpdateRolePasswordsAsync(conn, "Instructor", staffHash, placeholderHash, brokenAdminHash, cancellationToken);
            await UpdateRolePasswordsAsync(conn, "Student", studentHash, placeholderHash, brokenAdminHash, cancellationToken);
        }
    }

    private static async Task UpdateRolePasswordsAsync(
        NpgsqlConnection conn,
        string role,
        string newHash,
        string p1,
        string p2,
        CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand(
            "UPDATE users SET password_hash = @hash WHERE role::text = @role AND password_hash IN (@p1, @p2);", conn);
        cmd.Parameters.AddWithValue("hash", newHash);
        cmd.Parameters.AddWithValue("role", role);
        cmd.Parameters.AddWithValue("p1", p1);
        cmd.Parameters.AddWithValue("p2", p2);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
