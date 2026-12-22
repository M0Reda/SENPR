using CourseManagementApi.Data;
using CourseManagementApi.DTOs.User;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class UserService : IUserService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;

    public UserService(EduBotDb db, ICurrentUserService currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    public async Task<IReadOnlyList<UserReadDto>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin)
            throw new ForbiddenException("Only administrators can list all users.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT user_id, first_name, last_name, university_email, role::text
            FROM users
            ORDER BY first_name, last_name;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);

        var result = new List<UserReadDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            result.Add(new UserReadDto
            {
                Id = reader.GetString(0),
                FullName = $"{reader.GetString(1)} {reader.GetString(2)}".Trim(),
                Email = reader.GetString(3),
                Role = reader.GetString(4) == "Instructor" ? "Professor" : reader.GetString(4)
            });
        }
        return result;
    }

    public async Task<UserReadDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
    {
        if (_currentUser.UserId == null)
            throw new ForbiddenException("Authentication required.");

        if (!_currentUser.IsAdmin && !string.Equals(_currentUser.UserId, id, StringComparison.OrdinalIgnoreCase))
            throw new ForbiddenException("You can only view your own user record.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        const string sql = @"
            SELECT user_id, first_name, last_name, university_email, role::text
            FROM users
            WHERE user_id = @id
            LIMIT 1;";

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("id", id);

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return null;

        var rawRole = reader.GetString(4);
        return new UserReadDto
        {
            Id = reader.GetString(0),
            FullName = $"{reader.GetString(1)} {reader.GetString(2)}".Trim(),
            Email = reader.GetString(3),
            Role = rawRole == "Instructor" ? "Professor" : rawRole
        };
    }
}
