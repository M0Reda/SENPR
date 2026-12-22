using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Advisor;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class AdvisorService : IAdvisorService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;
    private readonly INotificationService _notifications;

    public AdvisorService(EduBotDb db, ICurrentUserService currentUser, INotificationService notifications)
    {
        _db = db;
        _currentUser = currentUser;
        _notifications = notifications;
    }

    public async Task<IReadOnlyList<AdviseeDto>> GetMyAdviseesAsync(CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && _currentUser.Role != Enums.UserRole.Advisor)
            throw new ForbiddenException("Only advisors or administrators can view advisees.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        var where = _currentUser.IsAdmin ? "" : "WHERE s.advisor_id = @aid";
        if (!_currentUser.IsAdmin)
            cmd.Parameters.AddWithValue("aid", _currentUser.UserId!);

        cmd.CommandText = $@"
            SELECT s.student_id, u.first_name || ' ' || u.last_name AS full_name,
                   u.university_email, s.major, s.current_semester_level,
                   s.total_credits_completed, s.gpa, s.standing_status,
                   s.consecutive_probation_warnings, s.enrollment_phase,
                   (SELECT COUNT(*) FROM student_holds h WHERE h.student_id = s.student_id AND h.is_active = TRUE) AS active_holds,
                   (SELECT COUNT(*) FROM advising_tickets t WHERE t.student_id = s.student_id AND t.status IN ('Escalated', 'Open')) AS open_tickets
            FROM students s
            JOIN users u ON u.user_id = s.student_id
            {where}
            ORDER BY s.student_id;";

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<AdviseeDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            var sid = reader.GetString(0);
            list.Add(new AdviseeDto
            {
                Id = sid,
                UniversityId = sid,
                FullName = reader.GetString(1),
                Email = reader.GetString(2),
                Major = reader.GetString(3),
                CurrentSemesterLevel = reader.GetInt32(4),
                TotalCreditsCompleted = reader.GetInt32(5),
                Gpa = reader.IsDBNull(6) ? null : reader.GetDecimal(6),
                StandingStatus = reader.GetString(7),
                ConsecutiveProbationWarnings = reader.GetInt32(8),
                EnrollmentPhase = reader.GetString(9),
                ActiveHoldsCount = Convert.ToInt32(reader.GetInt64(10)),
                OpenTicketsCount = Convert.ToInt32(reader.GetInt64(11))
            });
        }
        return list;
    }

    public async Task<IReadOnlyList<AdvisingTicketDto>> GetTicketsAsync(CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(_currentUser.UserId))
            throw new ForbiddenException("Authentication required.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        if (_currentUser.IsStudent)
        {
            cmd.CommandText = @"
                SELECT t.ticket_id, t.student_id, u.first_name || ' ' || u.last_name AS student_name,
                       s.gpa, s.standing_status, t.intent_category, t.status::text, t.priority::text,
                       t.assigned_to, t.academic_term, t.decision_note, t.created_at
                FROM advising_tickets t
                JOIN students s ON s.student_id = t.student_id
                JOIN users u ON u.user_id = t.student_id
                WHERE t.student_id = @uid
                  AND (t.status IN ('Escalated', 'Open') OR t.decision_note IS NOT NULL)
                ORDER BY t.created_at DESC
                LIMIT 50;";
            cmd.Parameters.AddWithValue("uid", _currentUser.UserId);
        }
        else if (_currentUser.Role == Enums.UserRole.Advisor)
        {
            cmd.CommandText = @"
                SELECT t.ticket_id, t.student_id, u.first_name || ' ' || u.last_name AS student_name,
                       s.gpa, s.standing_status, t.intent_category, t.status::text, t.priority::text,
                       t.assigned_to, t.academic_term, t.decision_note, t.created_at
                FROM advising_tickets t
                JOIN students s ON s.student_id = t.student_id
                JOIN users u ON u.user_id = t.student_id
                WHERE t.assigned_to = @uid
                  AND (t.status IN ('Escalated', 'Open') OR t.decision_note IS NOT NULL)
                ORDER BY
                    CASE t.status::text WHEN 'Escalated' THEN 1 WHEN 'Open' THEN 2 ELSE 3 END,
                    CASE t.priority::text WHEN 'Urgent' THEN 1 WHEN 'High' THEN 2 ELSE 3 END,
                    t.created_at DESC
                LIMIT 100;";
            cmd.Parameters.AddWithValue("uid", _currentUser.UserId);
        }
        else if (_currentUser.IsAdmin)
        {
            cmd.CommandText = @"
                SELECT t.ticket_id, t.student_id, u.first_name || ' ' || u.last_name AS student_name,
                       s.gpa, s.standing_status, t.intent_category, t.status::text, t.priority::text,
                       t.assigned_to, t.academic_term, t.decision_note, t.created_at
                FROM advising_tickets t
                JOIN students s ON s.student_id = t.student_id
                JOIN users u ON u.user_id = t.student_id
                WHERE t.status IN ('Escalated', 'Open') OR t.decision_note IS NOT NULL
                ORDER BY
                    CASE t.status::text WHEN 'Escalated' THEN 1 WHEN 'Open' THEN 2 ELSE 3 END,
                    CASE t.priority::text WHEN 'Urgent' THEN 1 WHEN 'High' THEN 2 ELSE 3 END,
                    t.created_at DESC
                LIMIT 100;";
        }
        else
        {
            throw new ForbiddenException("You are not allowed to view advising tickets.");
        }

        var tickets = new List<AdvisingTicketDto>();
        await using (var reader = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                tickets.Add(new AdvisingTicketDto
                {
                    TicketId = reader.GetString(0),
                    StudentId = reader.GetString(1),
                    StudentName = reader.GetString(2),
                    StudentGpa = reader.IsDBNull(3) ? null : reader.GetDecimal(3),
                    StudentStanding = reader.GetString(4),
                    IntentCategory = reader.GetString(5),
                    Status = reader.GetString(6),
                    Priority = reader.GetString(7),
                    AssignedTo = reader.GetString(8),
                    AcademicTerm = reader.GetString(9),
                    DecisionNote = reader.IsDBNull(10) ? null : reader.GetString(10),
                    CreatedAt = reader.GetDateTime(11)
                });
            }
        }

        if (tickets.Count > 0)
        {
            var ids = tickets.Select(t => t.TicketId).ToArray();
            await using var msgCmd = new NpgsqlCommand(@"
                SELECT ticket_id, turn_no, role, message_text, sent_at
                FROM advising_messages
                WHERE ticket_id = ANY(@ids)
                ORDER BY ticket_id, turn_no;", conn);
            msgCmd.Parameters.AddWithValue("ids", ids);

            var byId = tickets.ToDictionary(t => t.TicketId);
            await using var mr = await msgCmd.ExecuteReaderAsync(cancellationToken);
            while (await mr.ReadAsync(cancellationToken))
            {
                var tid = mr.GetString(0);
                if (byId.TryGetValue(tid, out var ticket))
                {
                    ticket.Messages.Add(new TicketMessageDto
                    {
                        TurnNo = mr.GetInt32(1),
                        Role = mr.GetString(2),
                        MessageText = mr.GetString(3),
                        SentAt = mr.GetDateTime(4)
                    });
                }
            }
        }

        return tickets;
    }

    public async Task<AdvisingTicketDto> CreateTicketFromBotAsync(CreateTicketDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsStudent || string.IsNullOrWhiteSpace(_currentUser.UserId))
            throw new ForbiddenException("Only students can submit advising tickets.");

        var studentId = _currentUser.UserId;
        var priority = dto.Priority is "Normal" or "High" or "Urgent" ? dto.Priority : "High";

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);

        string advisorId;
        await using (var advCmd = new NpgsqlCommand("SELECT advisor_id FROM students WHERE student_id = @sid LIMIT 1;", conn))
        {
            advCmd.Parameters.AddWithValue("sid", studentId);
            advisorId = (await advCmd.ExecuteScalarAsync(cancellationToken))?.ToString()
                ?? throw new BadRequestException("Student advisor not found.");
        }

        var ticketId = $"TKT-{DateTime.UtcNow:yyMMdd}-{Random.Shared.Next(1000, 9999)}";
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            await using (var insTicket = new NpgsqlCommand(@"
                INSERT INTO advising_tickets (ticket_id, student_id, intent_category, status, priority, assigned_to, academic_term, academic_week)
                VALUES (@tid, @sid, @cat, 'Escalated'::ticket_status_type, @prio::ticket_priority_type, @adv, 'First Semester / 2026-2027', 12);", conn, tx))
            {
                insTicket.Parameters.AddWithValue("tid", ticketId);
                insTicket.Parameters.AddWithValue("sid", studentId);
                insTicket.Parameters.AddWithValue("cat", dto.IntentCategory.Trim());
                insTicket.Parameters.AddWithValue("prio", priority);
                insTicket.Parameters.AddWithValue("adv", advisorId);
                await insTicket.ExecuteNonQueryAsync(cancellationToken);
            }

            await using (var insMsg1 = new NpgsqlCommand(@"
                INSERT INTO advising_messages (ticket_id, turn_no, role, message_text)
                VALUES (@tid, 1, 'student', @msg);", conn, tx))
            {
                insMsg1.Parameters.AddWithValue("tid", ticketId);
                insMsg1.Parameters.AddWithValue("msg", dto.Message.Trim());
                await insMsg1.ExecuteNonQueryAsync(cancellationToken);
            }

            await using (var insMsg2 = new NpgsqlCommand(@"
                INSERT INTO advising_messages (ticket_id, turn_no, role, message_text)
                VALUES (@tid, 2, 'edubot', 'Escalated by Pixi to your academic advisor for review and approval.');", conn, tx))
            {
                insMsg2.Parameters.AddWithValue("tid", ticketId);
                await insMsg2.ExecuteNonQueryAsync(cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        var all = await GetTicketsAsync(cancellationToken);
        return all.First(t => t.TicketId == ticketId);
    }

    public async Task<AdvisingTicketDto?> DecideTicketAsync(string ticketId, DecideTicketDto dto, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && _currentUser.Role != Enums.UserRole.Advisor)
            throw new ForbiddenException("Only advisors or administrators can decide on tickets.");

        var isApproved = string.Equals(dto.Decision, "Approved", StringComparison.OrdinalIgnoreCase);
        var newStatus = isApproved ? "Resolved" : "Closed";
        var noteText = string.IsNullOrWhiteSpace(dto.Note)
            ? (isApproved ? "Approved by academic advisor." : "Disagreed / declined by academic advisor.")
            : $"{(isApproved ? "Approved" : "Disagreed")}: {dto.Note.Trim()}";

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            // Advisors may only decide tickets of their own advisees; admins may decide any ticket.
            string? studentId;
            await using (var upd = new NpgsqlCommand($@"
                UPDATE advising_tickets t
                SET status = @st::ticket_status_type,
                    decision_note = @note
                FROM students s
                WHERE t.ticket_id = @tid
                  AND s.student_id = t.student_id
                  {(_currentUser.IsAdmin ? "" : "AND s.advisor_id = @aid")}
                RETURNING t.student_id;", conn, tx))
            {
                upd.Parameters.AddWithValue("st", newStatus);
                upd.Parameters.AddWithValue("note", noteText);
                upd.Parameters.AddWithValue("tid", ticketId);
                if (!_currentUser.IsAdmin)
                    upd.Parameters.AddWithValue("aid", _currentUser.UserId!);
                studentId = (await upd.ExecuteScalarAsync(cancellationToken))?.ToString();
            }

            if (studentId == null)
            {
                await tx.RollbackAsync(cancellationToken);
                return null;
            }

            await _notifications.NotifyAsync(conn, tx, studentId,
                isApproved ? "Advising request approved" : "Advising request declined",
                $"Ticket {ticketId}: {noteText}", "Advising", cancellationToken);

            int nextTurn;
            await using (var turnCmd = new NpgsqlCommand(
                "SELECT COALESCE(MAX(turn_no), 0) + 1 FROM advising_messages WHERE ticket_id = @tid;", conn, tx))
            {
                turnCmd.Parameters.AddWithValue("tid", ticketId);
                nextTurn = Convert.ToInt32(await turnCmd.ExecuteScalarAsync(cancellationToken));
            }

            await using (var insMsg = new NpgsqlCommand(@"
                INSERT INTO advising_messages (ticket_id, turn_no, role, message_text)
                VALUES (@tid, @turn, 'advisor', @msg);", conn, tx))
            {
                insMsg.Parameters.AddWithValue("tid", ticketId);
                insMsg.Parameters.AddWithValue("turn", nextTurn);
                insMsg.Parameters.AddWithValue("msg", noteText);
                await insMsg.ExecuteNonQueryAsync(cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        var tickets = await GetTicketsAsync(cancellationToken);
        return tickets.FirstOrDefault(t => t.TicketId == ticketId);
    }

    public async Task<IReadOnlyList<StudentHoldDto>> GetHoldsAsync(CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && _currentUser.Role != Enums.UserRole.Advisor)
            throw new ForbiddenException("Only advisors or administrators can view student holds.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        var where = _currentUser.IsAdmin ? "" : "WHERE s.advisor_id = @aid";
        if (!_currentUser.IsAdmin)
            cmd.Parameters.AddWithValue("aid", _currentUser.UserId!);

        cmd.CommandText = $@"
            SELECT h.hold_id, h.student_id, u.first_name || ' ' || u.last_name AS student_name,
                   h.hold_type::text, h.reason, h.blocks_registration, h.is_active,
                   h.created_at, h.resolved_at
            FROM student_holds h
            JOIN students s ON s.student_id = h.student_id
            JOIN users u ON u.user_id = h.student_id
            {where}
            ORDER BY h.is_active DESC, h.created_at DESC;";

        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        var list = new List<StudentHoldDto>();
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new StudentHoldDto
            {
                HoldId = reader.GetInt32(0),
                StudentId = reader.GetString(1),
                StudentName = reader.GetString(2),
                HoldType = reader.GetString(3),
                Reason = reader.GetString(4),
                BlocksRegistration = reader.GetBoolean(5),
                IsActive = reader.GetBoolean(6),
                CreatedAt = reader.GetDateTime(7),
                ResolvedAt = reader.IsDBNull(8) ? null : reader.GetDateTime(8)
            });
        }
        return list;
    }

    public async Task<StudentHoldDto?> ResolveHoldAsync(int holdId, CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAdmin && _currentUser.Role != Enums.UserRole.Advisor)
            throw new ForbiddenException("Only advisors or administrators can resolve holds.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        // Advisors may only resolve holds of their own advisees.
        await using var cmd = new NpgsqlCommand($@"
            UPDATE student_holds h
            SET is_active = FALSE, resolved_at = CURRENT_TIMESTAMP
            FROM students s
            WHERE h.hold_id = @id
              AND s.student_id = h.student_id
              {(_currentUser.IsAdmin ? "" : "AND s.advisor_id = @aid")}
            RETURNING h.student_id, h.hold_type::text;", conn);
        cmd.Parameters.AddWithValue("id", holdId);
        if (!_currentUser.IsAdmin)
            cmd.Parameters.AddWithValue("aid", _currentUser.UserId!);

        string studentId, holdType;
        await using (var r = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            if (!await r.ReadAsync(cancellationToken))
                return null;
            studentId = r.GetString(0);
            holdType = r.GetString(1);
        }

        await _notifications.NotifyAsync(conn, null, studentId, "Hold removed",
            $"Your {holdType.Replace('_', ' ')} hold has been resolved by your advisor.", "Advising", cancellationToken);

        var holds = await GetHoldsAsync(cancellationToken);
        return holds.FirstOrDefault(h => h.HoldId == holdId);
    }
}
