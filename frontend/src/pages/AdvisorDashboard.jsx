import { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../services/api';
import ScheduleTicketsPanel from '../components/ScheduleTicketsPanel';

const difficultyBadge = (priority) => {
  if (priority === 'Urgent') return { label: 'Urgent (Hard)', bg: '#fee2e2', color: '#991b1b' };
  if (priority === 'High') return { label: 'High (Medium-Hard)', bg: '#fef3c7', color: '#92400e' };
  return { label: 'Normal (Easy)', bg: '#dbeafe', color: '#1e40af' };
};

const statusBadge = (status) => {
  if (status === 'Escalated' || status === 'Open') return { label: 'Pending Review', bg: '#ffedd5', color: '#9a3412' };
  if (status === 'Resolved') return { label: 'Approved', bg: '#d1fae5', color: '#065f46' };
  return { label: 'Disagreed', bg: '#fee2e2', color: '#991b1b' };
};

const AdvisorDashboard = () => {
  const location = useLocation();
  // 'home' | 'schedule-tickets' | 'tickets' | 'advisees' | 'atrisk' | 'holds'
  const [activeService, setActiveService] = useState(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'schedule-tickets' || tab === 'tickets' ? 'schedule-tickets' : 'home';
  });
  const [advisor, setAdvisor] = useState(null);
  const [advisees, setAdvisees] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [holds, setHolds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Ticket filters & decision notes
  const [ticketStatusFilter, setTicketStatusFilter] = useState('pending'); // pending | resolved | disagreed | all
  const [ticketDifficultyFilter, setTicketDifficultyFilter] = useState('all'); // all | Urgent | High | Normal
  const [ticketSort, setTicketSort] = useState('priority'); // priority | newest | student
  const [decisionNotes, setDecisionNotes] = useState({});
  const [decidingId, setDecidingId] = useState(null);

  // Advisees search, filter & sort
  const [advSearch, setAdvSearch] = useState('');
  const [advStandingFilter, setAdvStandingFilter] = useState('all');
  const [advSemesterFilter, setAdvSemesterFilter] = useState('all');
  const [advSort, setAdvSort] = useState('name_asc');

  // Holds filter
  const [holdsFilter, setHoldsFilter] = useState('active'); // active | resolved | all

  useEffect(() => {
    const goHome = () => setActiveService('home');
    const openScheduleTickets = () => setActiveService('schedule-tickets');
    window.addEventListener('portal-go-home', goHome);
    window.addEventListener('portal-open-tickets', openScheduleTickets);
    return () => {
      window.removeEventListener('portal-go-home', goHome);
      window.removeEventListener('portal-open-tickets', openScheduleTickets);
    };
  }, []);

  useEffect(() => {
    const tab = new URLSearchParams(location.search).get('tab');
    if (tab === 'schedule-tickets' || tab === 'tickets') {
      setActiveService('schedule-tickets');
    }
  }, [location.search]);

  const fetchAll = async () => {
    try {
      setLoading(true);
      const [meRes, advRes, tktRes, holdRes] = await Promise.all([
        api.get('/instructors'),
        api.get('/advisor/advisees'),
        api.get('/advisor/tickets'),
        api.get('/advisor/holds')
      ]);
      setAdvisor(meRes.data[0] || null);
      setAdvisees(advRes.data || []);
      setTickets(tktRes.data || []);
      setHolds(holdRes.data || []);
      setError('');
    } catch (err) {
      setError('Failed to load Advisor Portal data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const pendingTicketsCount = useMemo(
    () => tickets.filter((t) => t.status === 'Escalated' || t.status === 'Open').length,
    [tickets]
  );

  const atRiskAdvisees = useMemo(
    () =>
      advisees
        .filter(
          (s) =>
            (s.gpa != null && s.gpa < 2.0) ||
            s.consecutiveProbationWarnings > 0 ||
            (s.standingStatus && s.standingStatus.toLowerCase().includes('probation'))
        )
        .sort((a, b) => (b.consecutiveProbationWarnings - a.consecutiveProbationWarnings) || ((a.gpa ?? 4) - (b.gpa ?? 4))),
    [advisees]
  );

  const activeHoldsCount = useMemo(() => holds.filter((h) => h.isActive).length, [holds]);

  const filteredTickets = useMemo(() => {
    const prioRank = { Urgent: 1, High: 2, Normal: 3 };
    return tickets
      .filter((t) => {
        if (ticketStatusFilter === 'pending' && t.status !== 'Escalated' && t.status !== 'Open') return false;
        if (ticketStatusFilter === 'resolved' && t.status !== 'Resolved') return false;
        if (ticketStatusFilter === 'disagreed' && t.status !== 'Closed' && t.status !== 'Declined') return false;
        if (ticketDifficultyFilter !== 'all' && t.priority !== ticketDifficultyFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (ticketSort === 'priority') {
          return (prioRank[a.priority] || 9) - (prioRank[b.priority] || 9) || new Date(b.createdAt) - new Date(a.createdAt);
        }
        if (ticketSort === 'student') {
          return a.studentName.localeCompare(b.studentName);
        }
        return new Date(b.createdAt) - new Date(a.createdAt);
      });
  }, [tickets, ticketStatusFilter, ticketDifficultyFilter, ticketSort]);

  const filteredAdvisees = useMemo(() => {
    const q = advSearch.trim().toLowerCase();
    return advisees
      .filter((s) => {
        if (advStandingFilter !== 'all' && !s.standingStatus.toLowerCase().includes(advStandingFilter.toLowerCase())) return false;
        if (advSemesterFilter !== 'all' && String(s.currentSemesterLevel) !== advSemesterFilter) return false;
        if (
          q &&
          !s.fullName.toLowerCase().includes(q) &&
          !s.universityId.toLowerCase().includes(q) &&
          !s.email.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (advSort) {
          case 'name_desc': return b.fullName.localeCompare(a.fullName);
          case 'id_asc': return a.universityId.localeCompare(b.universityId);
          case 'gpa_desc': return (b.gpa ?? -1) - (a.gpa ?? -1);
          case 'gpa_asc': return (a.gpa ?? 99) - (b.gpa ?? 99);
          case 'sem_desc': return b.currentSemesterLevel - a.currentSemesterLevel;
          case 'sem_asc': return a.currentSemesterLevel - b.currentSemesterLevel;
          default: return a.fullName.localeCompare(b.fullName);
        }
      });
  }, [advisees, advSearch, advStandingFilter, advSemesterFilter, advSort]);

  const filteredHolds = useMemo(() => {
    return holds.filter((h) => {
      if (holdsFilter === 'active') return h.isActive;
      if (holdsFilter === 'resolved') return !h.isActive;
      return true;
    });
  }, [holds, holdsFilter]);

  const handleDecideTicket = async (ticketId, decision) => {
    try {
      setDecidingId(ticketId);
      await api.put(`/advisor/tickets/${ticketId}/decide`, {
        decision,
        note: decisionNotes[ticketId] || ''
      });
      setDecisionNotes((prev) => ({ ...prev, [ticketId]: '' }));
      await fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save decision.');
    } finally {
      setDecidingId(null);
    }
  };

  const handleResolveHold = async (holdId) => {
    if (!window.confirm('Mark this hold as resolved?')) return;
    try {
      await api.put(`/advisor/holds/${holdId}/resolve`);
      await fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to resolve hold.');
    }
  };

  if (loading) return <div className="container"><p>Loading advisor portal...</p></div>;
  if (error) return <div className="container"><p style={{ color: 'var(--danger)' }}>{error}</p></div>;

  return (
    <div className="student-portal-shell">
      {/* FIXED LEFT SIDEBAR */}
      <aside className="portal-sidebar">
        <div className="portal-sidebar-title">Advisor Services</div>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'home' ? 'active' : ''}`}
          onClick={() => setActiveService('home')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5 9.5V20h14V9.5" />
          </svg>
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'schedule-tickets' ? 'active' : ''}`}
          onClick={() => setActiveService('schedule-tickets')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 11l3 3L22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
          <span>Schedule Tickets</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'tickets' ? 'active' : ''}`}
          onClick={() => setActiveService('tickets')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span>Advising Tickets ({pendingTicketsCount})</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'advisees' ? 'active' : ''}`}
          onClick={() => setActiveService('advisees')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
          <span>My Advisees ({advisees.length})</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'atrisk' ? 'active' : ''}`}
          onClick={() => setActiveService('atrisk')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span>At-Risk & Probation ({atRiskAdvisees.length})</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'holds' ? 'active' : ''}`}
          onClick={() => setActiveService('holds')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <span>Student Holds ({activeHoldsCount})</span>
        </button>
      </aside>

      {/* MAIN CONTENT */}
      <main className="portal-main">
        {/* 1. HOMEPAGE */}
        {activeService === 'home' && (
          <div className="services-home-wrapper">
            <div className="services-home-header">
              <h1>Welcome, {advisor?.fullName || 'Academic Advisor'}</h1>
              <p>
                {advisor?.department || 'Computer Engineering'}
                {advisor?.profile?.officeLocation ? ` · ${advisor.profile.officeLocation}` : ''} — Select a service below or from the left menu.
              </p>
            </div>

            <div className="services-big-grid">
              <button type="button" className="service-big-card" onClick={() => setActiveService('schedule-tickets')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M9 11l3 3L22 4" />
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                  </svg>
                </div>
                <h2>Schedule Tickets</h2>
                <p>Review Pixie AI schedule proposals sorted by priority and risk level, edit courses, and approve registrations.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('tickets')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                </div>
                <h2>Advising Tickets</h2>
                <p>{pendingTicketsCount} escalated advising tickets waiting for your review and approval.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('advisees')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <h2>My Advisees</h2>
                <p>View, filter, and sort your {advisees.length} assigned students by GPA, semester, or standing.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('atrisk')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </div>
                <h2>At-Risk & Probation</h2>
                <p>Monitor {atRiskAdvisees.length} advisees with GPA below 2.0 or academic probation warnings.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('holds')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="3" y="11" width="18" height="11" rx="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </div>
                <h2>Student Holds</h2>
                <p>Review and resolve {activeHoldsCount} active registration or academic holds for your advisees.</p>
              </button>
            </div>
          </div>
        )}

        {/* 2a. SCHEDULE APPROVAL TICKETS (FROM PIXIE AI SCHEDULER) */}
        {activeService === 'schedule-tickets' && <ScheduleTicketsPanel />}

        {/* 2b. ADVISING TICKETS (ESCALATED REQUESTS) */}
        {activeService === 'tickets' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '0.4rem', fontSize: '1.85rem' }}>
              Advising Tickets
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
              Issues escalated from Pixie chatbot. Review difficulty level and Approve or Disagree with a note.
            </p>

            <div className="toolbar-bar">
              <select className="toolbar-select" value={ticketStatusFilter} onChange={(e) => setTicketStatusFilter(e.target.value)}>
                <option value="pending">Status: Pending Review ({pendingTicketsCount})</option>
                <option value="resolved">Status: Approved</option>
                <option value="disagreed">Status: Disagreed</option>
                <option value="all">Status: All Tickets</option>
              </select>

              <select className="toolbar-select" value={ticketDifficultyFilter} onChange={(e) => setTicketDifficultyFilter(e.target.value)}>
                <option value="all">Difficulty: All Levels</option>
                <option value="Urgent">Difficulty: Urgent (Hard)</option>
                <option value="High">Difficulty: High (Medium-Hard)</option>
                <option value="Normal">Difficulty: Normal (Easy)</option>
              </select>

              <select className="toolbar-select" value={ticketSort} onChange={(e) => setTicketSort(e.target.value)}>
                <option value="priority">Arrange by: Difficulty (Highest First)</option>
                <option value="newest">Arrange by: Newest First</option>
                <option value="student">Arrange by: Student Name (A–Z)</option>
              </select>
            </div>

            {filteredTickets.length === 0 ? (
              <div className="semester-section">
                <p style={{ color: 'var(--text-muted)' }}>No tickets match your current filter.</p>
              </div>
            ) : (
              filteredTickets.map((t) => {
                const diff = difficultyBadge(t.priority);
                const st = statusBadge(t.status);
                const isPending = t.status === 'Escalated' || t.status === 'Open';
                return (
                  <div className="semester-section" key={t.ticketId}>
                    <div className="semester-section-header">
                      <div>
                        <div className="semester-section-title">
                          {t.intentCategory} <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)', fontWeight: '500' }}>({t.ticketId})</span>
                        </div>
                        <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                          Student: <strong>{t.studentName}</strong> ({t.studentId}) · GPA: <strong>{t.studentGpa != null ? t.studentGpa.toFixed(1) : 'New'}</strong> · {t.studentStanding}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span className="semester-badge" style={{ background: diff.bg, color: diff.color }}>
                          Difficulty: {diff.label}
                        </span>
                        <span className="semester-badge" style={{ background: st.bg, color: st.color }}>
                          {st.label}
                        </span>
                      </div>
                    </div>

                    {/* Conversation History */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1rem' }}>
                      {t.messages.map((m) => (
                        <div
                          key={m.turnNo}
                          style={{
                            background: m.role === 'student' ? '#f8fafc' : m.role === 'advisor' ? '#ecfdf5' : '#eff6ff',
                            borderLeft: `4px solid ${m.role === 'student' ? 'var(--primary)' : m.role === 'advisor' ? '#059669' : 'var(--secondary)'}`,
                            padding: '0.65rem 0.9rem',
                            borderRadius: '8px',
                            fontSize: '0.9rem'
                          }}
                        >
                          <div style={{ fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.2rem' }}>
                            {m.role === 'edubot' ? 'Pixie' : m.role}
                          </div>
                          <div>{m.messageText}</div>
                        </div>
                      ))}
                    </div>

                    {isPending ? (
                      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        <input
                          type="text"
                          className="form-control"
                          style={{ flex: 1, minWidth: '240px', padding: '0.6rem 0.85rem' }}
                          placeholder="Add your decision note / explanation for the student..."
                          value={decisionNotes[t.ticketId] || ''}
                          onChange={(e) => setDecisionNotes((p) => ({ ...p, [t.ticketId]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ background: '#059669' }}
                          disabled={decidingId === t.ticketId}
                          onClick={() => handleDecideTicket(t.ticketId, 'Approved')}
                        >
                          Agree / Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={decidingId === t.ticketId}
                          onClick={() => handleDecideTicket(t.ticketId, 'Disagreed')}
                        >
                          Disagree / Decline
                        </button>
                      </div>
                    ) : (
                      t.decisionNote && (
                        <div style={{ fontSize: '0.88rem', color: 'var(--primary)', fontWeight: '600' }}>
                          Decision: {t.decisionNote}
                        </div>
                      )
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* 3. MY ADVISEES */}
        {activeService === 'advisees' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '1rem', fontSize: '1.85rem' }}>
              My Advisees ({filteredAdvisees.length} / {advisees.length})
            </h2>

            <div className="toolbar-bar">
              <input
                type="text"
                className="search-input"
                style={{ maxWidth: '280px' }}
                placeholder="Search by name, ID, or email..."
                value={advSearch}
                onChange={(e) => setAdvSearch(e.target.value)}
              />

              <select className="toolbar-select" value={advSort} onChange={(e) => setAdvSort(e.target.value)}>
                <option value="name_asc">Arrange by: Name (A–Z)</option>
                <option value="name_desc">Arrange by: Name (Z–A)</option>
                <option value="id_asc">Arrange by: Student ID</option>
                <option value="gpa_desc">Arrange by: GPA (High → Low)</option>
                <option value="gpa_asc">Arrange by: GPA (Low → High)</option>
                <option value="sem_desc">Arrange by: Semester (High → Low)</option>
                <option value="sem_asc">Arrange by: Semester (Low → High)</option>
              </select>

              <select className="toolbar-select" value={advStandingFilter} onChange={(e) => setAdvStandingFilter(e.target.value)}>
                <option value="all">Standing: All</option>
                <option value="Excellent">Excellent</option>
                <option value="Very Good">Very Good</option>
                <option value="Good">Good</option>
                <option value="Pass">Pass</option>
                <option value="Probation">Academic Probation</option>
              </select>

              <select className="toolbar-select" value={advSemesterFilter} onChange={(e) => setAdvSemesterFilter(e.target.value)}>
                <option value="all">Semester: All</option>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={String(n)}>Semester {n}</option>
                ))}
              </select>
            </div>

            <div className="semester-section">
              <table>
                <thead>
                  <tr>
                    <th>Student ID</th>
                    <th>Name</th>
                    <th>Semester</th>
                    <th>Credits</th>
                    <th>GPA</th>
                    <th>Standing</th>
                    <th>Holds / Tickets</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAdvisees.length === 0 ? (
                    <tr><td colSpan="7" style={{ textAlign: 'center' }}>No advisees match your filter.</td></tr>
                  ) : (
                    filteredAdvisees.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{s.universityId}</td>
                        <td>
                          <div>{s.fullName}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{s.email}</div>
                        </td>
                        <td>Sem {s.currentSemesterLevel} ({s.enrollmentPhase})</td>
                        <td>{s.totalCreditsCompleted} / 180</td>
                        <td style={{ fontWeight: '700', color: s.gpa != null && s.gpa < 2.0 ? '#c53030' : 'var(--primary)' }}>
                          {s.gpa != null ? s.gpa.toFixed(1) : 'New'}
                        </td>
                        <td>{s.standingStatus}</td>
                        <td>
                          {s.activeHoldsCount > 0 && <span className="semester-badge" style={{ background: '#fee2e2', color: '#991b1b', marginRight: '0.35rem' }}>{s.activeHoldsCount} Hold</span>}
                          {s.openTicketsCount > 0 && <span className="semester-badge" style={{ background: '#ffedd5', color: '#9a3412' }}>{s.openTicketsCount} Ticket</span>}
                          {s.activeHoldsCount === 0 && s.openTicketsCount === 0 && <span style={{ color: 'var(--text-muted)' }}>Clear</span>}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. AT-RISK & PROBATION MONITOR */}
        {activeService === 'atrisk' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '0.4rem', fontSize: '1.85rem' }}>
              At-Risk & Probation Monitor
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
              Advisees with GPA below 2.0 or consecutive academic probation warnings requiring proactive advising.
            </p>

            <div className="semester-section">
              {atRiskAdvisees.length === 0 ? (
                <p style={{ color: '#065f46', fontWeight: '600' }}>None of your advisees are currently on academic probation!</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Student ID</th>
                      <th>Name</th>
                      <th>GPA</th>
                      <th>Warnings</th>
                      <th>Standing</th>
                      <th>Credits</th>
                    </tr>
                  </thead>
                  <tbody>
                    {atRiskAdvisees.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{s.universityId}</td>
                        <td>{s.fullName}</td>
                        <td style={{ fontWeight: '800', color: '#c53030' }}>{s.gpa != null ? s.gpa.toFixed(1) : 'N/A'}</td>
                        <td>
                          <span className="semester-badge" style={{ background: '#fee2e2', color: '#991b1b' }}>
                            {s.consecutiveProbationWarnings} Warning{s.consecutiveProbationWarnings === 1 ? '' : 's'}
                          </span>
                        </td>
                        <td>{s.standingStatus}</td>
                        <td>{s.totalCreditsCompleted} / 180</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* 5. STUDENT HOLDS */}
        {activeService === 'holds' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '1rem', fontSize: '1.85rem' }}>
              Student Holds
            </h2>

            <div className="toolbar-bar">
              <select className="toolbar-select" value={holdsFilter} onChange={(e) => setHoldsFilter(e.target.value)}>
                <option value="active">Show: Active Holds ({activeHoldsCount})</option>
                <option value="resolved">Show: Resolved Holds</option>
                <option value="all">Show: All Holds</option>
              </select>
            </div>

            <div className="semester-section">
              {filteredHolds.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>No holds found for this filter.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Hold Type</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHolds.map((h) => (
                      <tr key={h.holdId}>
                        <td>
                          <strong style={{ color: 'var(--primary)' }}>{h.studentName}</strong>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{h.studentId}</div>
                        </td>
                        <td>{h.holdType}</td>
                        <td>{h.reason}</td>
                        <td>
                          <span
                            className="semester-badge"
                            style={{
                              background: h.isActive ? '#fee2e2' : '#d1fae5',
                              color: h.isActive ? '#991b1b' : '#065f46'
                            }}
                          >
                            {h.isActive ? 'Active' : 'Resolved'}
                          </span>
                        </td>
                        <td>
                          {h.isActive ? (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: '0.35rem 0.85rem', fontSize: '0.84rem' }}
                              onClick={() => handleResolveHold(h.holdId)}
                            >
                              Resolve Hold
                            </button>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default AdvisorDashboard;
