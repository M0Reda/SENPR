using System.Text.Json;
using CourseManagementApi.Data;
using CourseManagementApi.DTOs.Ticket;
using CourseManagementApi.Exceptions;
using CourseManagementApi.Services.Interfaces;
using Npgsql;

namespace CourseManagementApi.Services.Implementations;

public class TicketService : ITicketService
{
    private readonly EduBotDb _db;
    private readonly ICurrentUserService _currentUser;
    private readonly INotificationService _notifications;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly Dictionary<string, int> DangerRank = new(StringComparer.OrdinalIgnoreCase)
    {
        ["CRITICAL"] = 0,
        ["HIGH"] = 1,
        ["MEDIUM"] = 2,
        ["LOW"] = 3
    };

    public TicketService(EduBotDb db, ICurrentUserService currentUser, INotificationService notifications)
    {
        _db = db;
        _currentUser = currentUser;
        _notifications = notifications;
    }

    private const string SelectSql = @"
        SELECT t.id, t.student_id, COALESCE(u.first_name || ' ' || u.last_name, t.student_id) AS student_name,
               t.advisor_id, t.term, t.courses_json::text, t.credit_hours, t.priority, t.danger_level,
               t.reasons_json::text, t.status, t.created_at, t.decided_at, t.decided_by, t.decision_note
        FROM schedule_tickets t
        LEFT JOIN users u ON u.user_id = t.student_id";

    public async Task<IReadOnlyList<ScheduleTicketReadDto>> ListAsync(string status = "PENDING", CancellationToken cancellationToken = default)
    {
        EnsureAdvisorOrAdmin();
        var normalized = (status ?? "PENDING").Trim().ToUpperInvariant();

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand();
        cmd.Connection = conn;

        var where = new List<string>();
        if (!_currentUser.IsAdmin)
        {
            where.Add("t.advisor_id = @adv");
            cmd.Parameters.AddWithValue("adv", _currentUser.UserId!);
        }
        if (normalized != "ALL")
        {
            where.Add("UPPER(t.status) = @st");
            cmd.Parameters.AddWithValue("st", normalized);
        }

        cmd.CommandText = where.Count > 0
            ? $"{SelectSql} WHERE {string.Join(" AND ", where)};"
            : $"{SelectSql};";

        var items = new List<ScheduleTicketReadDto>();
        await using (var r = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            while (await r.ReadAsync(cancellationToken))
                items.Add(Map(r));
        }

        return items
            .OrderBy(t => t.Priority, StringComparer.OrdinalIgnoreCase)
            .ThenBy(t => DangerRank.TryGetValue(t.DangerLevel, out var rank) ? rank : 9)
            .ThenBy(t => t.CreatedAt)
            .ToList();
    }

    public async Task<ScheduleTicketReadDto> UpdateCoursesAsync(int ticketId, IReadOnlyList<string> courseCodes, string note = "", CancellationToken cancellationToken = default)
    {
        EnsureAdvisorOrAdmin();
        if (courseCodes == null || courseCodes.Count == 0)
            throw new BadRequestException("Select at least one course for the schedule.");

        var cleanedCodes = new List<string>();
        var dedup = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in courseCodes)
        {
            var c = (raw ?? string.Empty).Trim().ToUpperInvariant();
            if (string.IsNullOrEmpty(c)) continue;
            if (!dedup.Add(c))
                throw new BadRequestException($"Duplicate course {c} in schedule.");
            cleanedCodes.Add(c);
        }
        if (cleanedCodes.Count == 0)
            throw new BadRequestException("Select at least one course for the schedule.");

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            ScheduleTicketReadDto? ticket = null;
            await using (var getCmd = new NpgsqlCommand($"{SelectSql} WHERE t.id = @id FOR UPDATE OF t;", conn, tx))
            {
                getCmd.Parameters.AddWithValue("id", ticketId);
                await using var r = await getCmd.ExecuteReaderAsync(cancellationToken);
                if (await r.ReadAsync(cancellationToken))
                    ticket = Map(r);
            }

            if (ticket == null)
                throw new NotFoundException($"Ticket #{ticketId} not found.");
            if (!_currentUser.IsAdmin && !string.Equals(ticket.AdvisorId, _currentUser.UserId, StringComparison.OrdinalIgnoreCase))
                throw new ForbiddenException("Only the student's assigned advisor can modify this ticket.");
            if (!string.Equals(ticket.Status, "PENDING", StringComparison.OrdinalIgnoreCase))
                throw new BadRequestException($"Ticket #{ticketId} is {ticket.Status}, not PENDING.");

            var updatedCourses = new List<TicketCourseDto>();
            foreach (var code in cleanedCodes)
            {
                await using var cCmd = new NpgsqlCommand("SELECT course_title, credit_hours FROM courses WHERE course_code = @code;", conn, tx);
                cCmd.Parameters.AddWithValue("code", code);
                await using var crReader = await cCmd.ExecuteReaderAsync(cancellationToken);
                if (!await crReader.ReadAsync(cancellationToken))
                    throw new BadRequestException($"Course {code} does not exist in the catalog.");
                updatedCourses.Add(new TicketCourseDto
                {
                    Code = code,
                    Title = crReader.GetString(0),
                    CreditHours = crReader.GetInt32(1)
                });
            }

            ticket.Courses = updatedCourses;
            ticket.CreditHours = updatedCourses.Sum(c => c.CreditHours);

            var (_, existingTermCredits) = await ValidateCandidateCoursesAsync(conn, tx, ticket, cancellationToken);
            var (danger, priority, reasons) = await AssessRiskAsync(conn, tx, ticket, existingTermCredits, cancellationToken);

            var coursesJson = JsonSerializer.Serialize(updatedCourses, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
            var reasonsJson = JsonSerializer.Serialize(reasons);
            var noteToStore = string.IsNullOrWhiteSpace(note)
                ? ticket.DecisionNote
                : note.Trim();

            await using (var upd = new NpgsqlCommand(@"
                UPDATE schedule_tickets
                SET courses_json = @courses::jsonb,
                    credit_hours = @cr,
                    danger_level = @danger,
                    priority = @priority,
                    reasons_json = @reasons::jsonb,
                    decision_note = @note
                WHERE id = @id;", conn, tx))
            {
                upd.Parameters.AddWithValue("courses", coursesJson);
                upd.Parameters.AddWithValue("cr", ticket.CreditHours);
                upd.Parameters.AddWithValue("danger", danger);
                upd.Parameters.AddWithValue("priority", priority);
                upd.Parameters.AddWithValue("reasons", reasonsJson);
                upd.Parameters.AddWithValue("note", noteToStore);
                upd.Parameters.AddWithValue("id", ticketId);
                await upd.ExecuteNonQueryAsync(cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        return await GetByIdAsync(conn, ticketId, cancellationToken);
    }

    public async Task<ScheduleTicketReadDto> ApproveAsync(int ticketId, string note = "", CancellationToken cancellationToken = default)
    {
        EnsureAdvisorOrAdmin();

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            ScheduleTicketReadDto? ticket = null;
            await using (var getCmd = new NpgsqlCommand($"{SelectSql} WHERE t.id = @id FOR UPDATE OF t;", conn, tx))
            {
                getCmd.Parameters.AddWithValue("id", ticketId);
                await using var r = await getCmd.ExecuteReaderAsync(cancellationToken);
                if (await r.ReadAsync(cancellationToken))
                    ticket = Map(r);
            }

            if (ticket == null)
                throw new NotFoundException($"Ticket #{ticketId} not found.");
            if (!_currentUser.IsAdmin && !string.Equals(ticket.AdvisorId, _currentUser.UserId, StringComparison.OrdinalIgnoreCase))
                throw new ForbiddenException("Only the student's assigned advisor can decide this ticket.");
            if (!string.Equals(ticket.Status, "PENDING", StringComparison.OrdinalIgnoreCase))
                throw new BadRequestException($"Ticket #{ticketId} is {ticket.Status}, not PENDING.");

            await RevalidateAndApplyAsync(conn, tx, ticket, cancellationToken);

            await using (var upd = new NpgsqlCommand(@"
                UPDATE schedule_tickets
                SET status = 'APPROVED',
                    decided_at = CURRENT_TIMESTAMP,
                    decided_by = @by,
                    decision_note = @note
                WHERE id = @id;", conn, tx))
            {
                upd.Parameters.AddWithValue("by", _currentUser.UserId ?? "Admin");
                upd.Parameters.AddWithValue("note", note ?? string.Empty);
                upd.Parameters.AddWithValue("id", ticketId);
                await upd.ExecuteNonQueryAsync(cancellationToken);
            }

            var courseList = string.Join(", ", ticket.Courses.Select(c => c.Code));
            var approveDetail = string.IsNullOrWhiteSpace(note) ? "" : $" Note: {note.Trim()}";
            await _notifications.NotifyAsync(conn, tx, ticket.StudentId,
                "Schedule ticket approved",
                $"Ticket #{ticketId} ({ticket.Term}) approved — registered for {courseList} ({ticket.CreditHours} cr).{approveDetail}",
                "Advising", cancellationToken);

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        return await GetByIdAsync(conn, ticketId, cancellationToken);
    }

    public async Task<ScheduleTicketReadDto> RejectAsync(int ticketId, string note = "", CancellationToken cancellationToken = default)
    {
        EnsureAdvisorOrAdmin();

        await using var conn = await _db.OpenConnectionAsync(cancellationToken);
        await using var tx = await conn.BeginTransactionAsync(cancellationToken);
        try
        {
            string? advisorId = null;
            string? studentId = null;
            string? term = null;
            string? status = null;
            await using (var getCmd = new NpgsqlCommand("SELECT advisor_id, status, student_id, term FROM schedule_tickets WHERE id = @id FOR UPDATE;", conn, tx))
            {
                getCmd.Parameters.AddWithValue("id", ticketId);
                await using var r = await getCmd.ExecuteReaderAsync(cancellationToken);
                if (await r.ReadAsync(cancellationToken))
                {
                    advisorId = r.GetString(0);
                    status = r.GetString(1);
                    studentId = r.GetString(2);
                    term = r.GetString(3);
                }
            }

            if (advisorId == null)
                throw new NotFoundException($"Ticket #{ticketId} not found.");
            if (!_currentUser.IsAdmin && !string.Equals(advisorId, _currentUser.UserId, StringComparison.OrdinalIgnoreCase))
                throw new ForbiddenException("Only the student's assigned advisor can decide this ticket.");
            if (!string.Equals(status, "PENDING", StringComparison.OrdinalIgnoreCase))
                throw new BadRequestException($"Ticket #{ticketId} is {status}, not PENDING.");

            await using (var upd = new NpgsqlCommand(@"
                UPDATE schedule_tickets
                SET status = 'REJECTED',
                    decided_at = CURRENT_TIMESTAMP,
                    decided_by = @by,
                    decision_note = @note
                WHERE id = @id;", conn, tx))
            {
                upd.Parameters.AddWithValue("by", _currentUser.UserId ?? "Admin");
                upd.Parameters.AddWithValue("note", note ?? string.Empty);
                upd.Parameters.AddWithValue("id", ticketId);
                await upd.ExecuteNonQueryAsync(cancellationToken);
            }

            if (studentId != null)
            {
                var rejectDetail = string.IsNullOrWhiteSpace(note) ? "" : $" Note: {note.Trim()}";
                await _notifications.NotifyAsync(conn, tx, studentId,
                    "Schedule ticket declined",
                    $"Ticket #{ticketId} ({term}) was declined by your advisor.{rejectDetail}",
                    "Advising", cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(cancellationToken);
            throw;
        }

        return await GetByIdAsync(conn, ticketId, cancellationToken);
    }

    private async Task RevalidateAndApplyAsync(NpgsqlConnection conn, NpgsqlTransaction tx, ScheduleTicketReadDto ticket, CancellationToken ct)
    {
        await ValidateCandidateCoursesAsync(conn, tx, ticket, ct);

        // Resolve or create offerings in target term and enroll atomically
        string defaultProf = "Admin", defaultInst = "Admin";
        await using (var pCmd = new NpgsqlCommand("SELECT user_id FROM users WHERE role::text IN ('Professor', 'Instructor') LIMIT 1;", conn, tx))
            defaultProf = (await pCmd.ExecuteScalarAsync(ct))?.ToString() ?? "Admin";
        await using (var iCmd = new NpgsqlCommand("SELECT user_id FROM users WHERE role::text IN ('Professor', 'Instructor') OFFSET 1 LIMIT 1;", conn, tx))
            defaultInst = (await iCmd.ExecuteScalarAsync(ct))?.ToString() ?? defaultProf;

        var termPrefix = ticket.Term.Replace(" ", "").Replace("/", "").Replace("-", "");
        if (termPrefix.Length > 12) termPrefix = termPrefix[..12];

        foreach (var item in ticket.Courses)
        {
            string? offeringId;
            await using (var offCmd = new NpgsqlCommand(
                "SELECT offering_id FROM course_offerings WHERE course_code = @code AND semester_id = @term LIMIT 1;", conn, tx))
            {
                offCmd.Parameters.AddWithValue("code", item.Code);
                offCmd.Parameters.AddWithValue("term", ticket.Term);
                offeringId = (await offCmd.ExecuteScalarAsync(ct))?.ToString();
            }

            if (offeringId == null)
            {
                offeringId = $"OFF_{termPrefix}_{item.Code}";
                if (offeringId.Length > 25) offeringId = offeringId[..25];

                await using var insOff = new NpgsqlCommand(@"
                    INSERT INTO course_offerings (offering_id, course_code, semester_id, professor_id, instructor_id, max_capacity)
                    VALUES (@oid, @code, @term, @prof, @inst, 50)
                    ON CONFLICT (offering_id) DO NOTHING;", conn, tx);
                insOff.Parameters.AddWithValue("oid", offeringId);
                insOff.Parameters.AddWithValue("code", item.Code);
                insOff.Parameters.AddWithValue("term", ticket.Term);
                insOff.Parameters.AddWithValue("prof", defaultProf);
                insOff.Parameters.AddWithValue("inst", defaultInst);
                await insOff.ExecuteNonQueryAsync(ct);
            }

            var enrId = $"ENR{Guid.NewGuid():N}"[..15].ToUpperInvariant();
            await using var insEnr = new NpgsqlCommand(@"
                INSERT INTO course_enrollments (enrollment_id, offering_id, student_id, attendance_absence_count)
                VALUES (@eid, @oid, @sid, 0)
                ON CONFLICT (offering_id, student_id) DO NOTHING;", conn, tx);
            insEnr.Parameters.AddWithValue("eid", enrId);
            insEnr.Parameters.AddWithValue("oid", offeringId);
            insEnr.Parameters.AddWithValue("sid", ticket.StudentId);
            await insEnr.ExecuteNonQueryAsync(ct);
        }
    }

    private async Task<(int cap, int existingTermCredits)> ValidateCandidateCoursesAsync(
        NpgsqlConnection conn, NpgsqlTransaction tx, ScheduleTicketReadDto ticket, CancellationToken ct)
    {
        // 1. Check active registration holds
        await using (var holdCmd = new NpgsqlCommand(
            "SELECT hold_type::text, reason FROM student_holds WHERE student_id = @sid AND is_active = TRUE AND blocks_registration = TRUE LIMIT 1;",
            conn, tx))
        {
            holdCmd.Parameters.AddWithValue("sid", ticket.StudentId);
            await using var r = await holdCmd.ExecuteReaderAsync(ct);
            if (await r.ReadAsync(ct))
                throw new BadRequestException($"Registration blocked by {r.GetString(0)} hold: {r.GetString(1)}");
        }

        // 2. Passed courses & current in-progress courses & already-enrolled in target term
        var passed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using (var pCmd = new NpgsqlCommand(
            "SELECT DISTINCT course_code FROM student_transcripts WHERE student_id = @sid AND grade::text <> 'F';", conn, tx))
        {
            pCmd.Parameters.AddWithValue("sid", ticket.StudentId);
            await using var r = await pCmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct)) passed.Add(r.GetString(0));
        }

        var inProgress = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string? currentTerm = null;
        await using (var curCmd = new NpgsqlCommand(@"
            SELECT DISTINCT o.course_code, s.semester_id
            FROM course_enrollments e
            JOIN course_offerings o ON o.offering_id = e.offering_id
            JOIN academic_semesters s ON s.semester_id = o.semester_id AND s.is_current = TRUE
            WHERE e.student_id = @sid;", conn, tx))
        {
            curCmd.Parameters.AddWithValue("sid", ticket.StudentId);
            await using var r = await curCmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct))
            {
                inProgress.Add(r.GetString(0));
                currentTerm ??= r.GetString(1);
            }
        }

        var enrolledTargetTerm = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int existingTermCredits = 0;
        await using (var tCmd = new NpgsqlCommand(@"
            SELECT DISTINCT o.course_code, c.credit_hours
            FROM course_enrollments e
            JOIN course_offerings o ON o.offering_id = e.offering_id
            JOIN courses c ON c.course_code = o.course_code
            WHERE e.student_id = @sid AND o.semester_id = @term;", conn, tx))
        {
            tCmd.Parameters.AddWithValue("sid", ticket.StudentId);
            tCmd.Parameters.AddWithValue("term", ticket.Term);
            await using var r = await tCmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct))
            {
                enrolledTargetTerm.Add(r.GetString(0));
                existingTermCredits += r.GetInt32(1);
            }
        }

        // 3. Student credit cap
        int level = 1;
        decimal? gpa = null;
        await using (var stCmd = new NpgsqlCommand("SELECT current_semester_level, gpa FROM students WHERE student_id = @sid;", conn, tx))
        {
            stCmd.Parameters.AddWithValue("sid", ticket.StudentId);
            await using var r = await stCmd.ExecuteReaderAsync(ct);
            if (!await r.ReadAsync(ct))
                throw new BadRequestException($"Student {ticket.StudentId} no longer exists.");
            level = r.GetInt32(0);
            gpa = r.IsDBNull(1) ? null : r.GetDecimal(1);
        }

        int cap = gpa == null ? 18
            : gpa < 2.0m ? 12
            : (gpa >= 3.0m || (level >= 9 && gpa > 2.0m)) ? 21
            : 18;

        // 4. Validate each course + prerequisites + total credits
        int totalCredits = 0;
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in ticket.Courses)
        {
            if (!seen.Add(item.Code))
                throw new BadRequestException($"Duplicate course {item.Code} in schedule.");
            if (passed.Contains(item.Code))
                throw new BadRequestException($"{item.Code} is already passed.");
            if (enrolledTargetTerm.Contains(item.Code) || (string.Equals(ticket.Term, currentTerm, StringComparison.OrdinalIgnoreCase) && inProgress.Contains(item.Code)))
                throw new BadRequestException($"{item.Code} is already registered for {ticket.Term}.");

            int cr;
            await using (var cCmd = new NpgsqlCommand("SELECT credit_hours FROM courses WHERE course_code = @code;", conn, tx))
            {
                cCmd.Parameters.AddWithValue("code", item.Code);
                var obj = await cCmd.ExecuteScalarAsync(ct);
                if (obj == null)
                    throw new BadRequestException($"Course {item.Code} does not exist in the catalog.");
                cr = Convert.ToInt32(obj);
            }
            totalCredits += cr;

            await using var pqCmd = new NpgsqlCommand("SELECT prereq_course_code FROM course_prerequisites WHERE course_code = @code;", conn, tx);
            pqCmd.Parameters.AddWithValue("code", item.Code);
            await using var pqReader = await pqCmd.ExecuteReaderAsync(ct);
            while (await pqReader.ReadAsync(ct))
            {
                var p = pqReader.GetString(0);
                var metInCurrent = !string.Equals(ticket.Term, currentTerm, StringComparison.OrdinalIgnoreCase) && inProgress.Contains(p);
                if (!passed.Contains(p) && !metInCurrent)
                    throw new BadRequestException($"{item.Code} prerequisite {p} is not met.");
            }
        }

        var isSummer = ticket.Term.StartsWith("Summer", StringComparison.OrdinalIgnoreCase);
        var effectiveCredits = existingTermCredits + totalCredits;
        if (!isSummer && effectiveCredits > cap)
            throw new BadRequestException($"Schedule ({effectiveCredits} total credits) exceeds student's {cap}-credit cap.");
        if (isSummer && ticket.Courses.Count > 3)
            throw new BadRequestException("Summer term allows at most 3 courses.");

        return (cap, existingTermCredits);
    }

    private async Task<(string danger, string priority, List<string> reasons)> AssessRiskAsync(
        NpgsqlConnection conn, NpgsqlTransaction tx, ScheduleTicketReadDto ticket, int existingTermCredits, CancellationToken ct)
    {
        var reasons = new List<string>();
        var isSummer = ticket.Term.StartsWith("Summer", StringComparison.OrdinalIgnoreCase);
        var effectiveCredits = existingTermCredits + ticket.CreditHours;

        // Factor 1: Half-load (<= 9 credits in regular term)
        bool isHalfload = !isSummer && effectiveCredits > 0 && effectiveCredits <= 9;
        if (isHalfload)
            reasons.Add($"Half-load schedule ({effectiveCredits} credits <= 9 minimum full-time load).");

        // Factor 2: Course capacity full
        var fullCourses = new List<string>();
        foreach (var item in ticket.Courses)
        {
            await using var capCmd = new NpgsqlCommand(@"
                SELECT COALESCE(o.max_capacity, 50) AS max_cap, COUNT(e.enrollment_id) AS enrolled
                FROM course_offerings o
                LEFT JOIN course_enrollments e ON e.offering_id = o.offering_id
                WHERE o.course_code = @code AND o.semester_id = @term
                GROUP BY o.max_capacity;", conn, tx);
            capCmd.Parameters.AddWithValue("code", item.Code);
            capCmd.Parameters.AddWithValue("term", ticket.Term);
            await using var r = await capCmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct))
            {
                int maxCap = r.GetInt32(0);
                long enrolled = r.GetInt64(1);
                if (enrolled >= maxCap)
                {
                    fullCourses.Add($"{item.Code} ({enrolled}/{maxCap})");
                    break;
                }
            }
        }
        if (fullCourses.Count > 0)
            reasons.Add($"Course capacity is full: {string.Join(", ", fullCourses)}.");

        // Factor 3: Late credit-hour wise
        int completedCredits = 0;
        decimal? gpa = null;
        int probWarnings = 0;
        await using (var stCmd = new NpgsqlCommand(
            "SELECT total_credits_completed, gpa, consecutive_probation_warnings FROM students WHERE student_id = @sid;", conn, tx))
        {
            stCmd.Parameters.AddWithValue("sid", ticket.StudentId);
            await using var r = await stCmd.ExecuteReaderAsync(ct);
            if (await r.ReadAsync(ct))
            {
                completedCredits = r.GetInt32(0);
                gpa = r.IsDBNull(1) ? null : r.GetDecimal(1);
                probWarnings = r.GetInt32(2);
            }
        }

        int regSems = 0;
        await using (var semCmd = new NpgsqlCommand(
            "SELECT COUNT(DISTINCT semester_taken) FROM student_transcripts WHERE student_id = @sid AND semester_taken NOT LIKE 'Summer%';",
            conn, tx))
        {
            semCmd.Parameters.AddWithValue("sid", ticket.StudentId);
            regSems = Convert.ToInt32(await semCmd.ExecuteScalarAsync(ct));
        }

        int expectedCredits = Math.Min(180, regSems * 18);
        bool isLateCredits = regSems > 0 && completedCredits < expectedCredits;
        if (isLateCredits)
            reasons.Add($"Student is late credit-hour wise ({completedCredits}/{expectedCredits} credits completed after {regSems} regular semesters).");

        bool onProb = gpa.HasValue && gpa.Value < 2.0m;
        if (onProb) reasons.Add("Student is on academic probation (12-credit cap).");
        if (!isSummer && effectiveCredits > 18) reasons.Add($"Overload request ({effectiveCredits} credits).");
        if (probWarnings >= 2) reasons.Add("2+ consecutive probation warnings: change-of-major risk.");
        if (reasons.Count == 0) reasons.Add("On-pace full load with available course capacity (modified by advisor).");

        int riskHits = (isHalfload ? 1 : 0) + (fullCourses.Count > 0 ? 1 : 0) + (isLateCredits ? 1 : 0);
        string danger = (riskHits >= 2 || probWarnings >= 2 || (onProb && riskHits >= 1))
            ? "HIGH"
            : (riskHits == 1 || onProb || (!isSummer && effectiveCredits > 18))
                ? "MEDIUM"
                : "LOW";
        string priority = danger == "HIGH" ? "P1" : danger == "MEDIUM" ? "P2" : "P3";
        return (danger, priority, reasons);
    }

    private async Task<ScheduleTicketReadDto> GetByIdAsync(NpgsqlConnection conn, int ticketId, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"{SelectSql} WHERE t.id = @id LIMIT 1;", conn);
        cmd.Parameters.AddWithValue("id", ticketId);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct))
            throw new NotFoundException($"Ticket #{ticketId} not found.");
        return Map(r);
    }

    private void EnsureAdvisorOrAdmin()
    {
        if (!_currentUser.IsAdmin && _currentUser.Role != Enums.UserRole.Advisor)
            throw new ForbiddenException("Schedule tickets are restricted to academic advisors.");
    }

    private static ScheduleTicketReadDto Map(NpgsqlDataReader r)
    {
        var coursesJson = r.GetString(5);
        var reasonsJson = r.GetString(9);
        return new ScheduleTicketReadDto
        {
            Id = r.GetInt32(0),
            StudentId = r.GetString(1),
            StudentName = r.GetString(2),
            AdvisorId = r.GetString(3),
            Term = r.GetString(4),
            Courses = JsonSerializer.Deserialize<List<TicketCourseDto>>(coursesJson, JsonOpts) ?? new(),
            CreditHours = r.GetInt32(6),
            Priority = r.GetString(7),
            DangerLevel = r.GetString(8),
            Reasons = JsonSerializer.Deserialize<List<string>>(reasonsJson, JsonOpts) ?? new(),
            Status = r.GetString(10),
            CreatedAt = r.GetDateTime(11),
            DecidedAt = r.IsDBNull(12) ? null : r.GetDateTime(12),
            DecidedBy = r.IsDBNull(13) ? null : r.GetString(13),
            DecisionNote = r.IsDBNull(14) ? string.Empty : r.GetString(14)
        };
    }
}
