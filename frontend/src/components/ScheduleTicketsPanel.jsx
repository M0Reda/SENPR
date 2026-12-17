import { useState, useEffect } from 'react';
import api from '../services/api';

const dangerBadgeStyle = (danger) => {
  if (danger === 'CRITICAL') return { background: '#fee2e2', color: '#991b1b' };
  if (danger === 'HIGH') return { background: '#ffedd5', color: '#9a3412' };
  if (danger === 'MEDIUM') return { background: '#fef3c7', color: '#92400e' };
  return { background: '#d1fae5', color: '#065f46' };
};

const statusBadgeStyle = (status) => {
  if (status === 'APPROVED') return { background: '#d1fae5', color: '#065f46' };
  if (status === 'REJECTED') return { background: '#fee2e2', color: '#991b1b' };
  if (status === 'SUPERSEDED') return { background: '#edf2f7', color: '#4a5568' };
  return { background: '#dbeafe', color: '#1e40af' };
};

export default function ScheduleTicketsPanel() {
  const [tickets, setTickets] = useState([]);
  const [ticketFilter, setTicketFilter] = useState('PENDING');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [editingCourses, setEditingCourses] = useState(false);
  const [draftCourses, setDraftCourses] = useState([]);
  const [catalogCourses, setCatalogCourses] = useState([]);
  const [courseToAdd, setCourseToAdd] = useState('');

  const loadTickets = async (status = ticketFilter) => {
    try {
      setLoading(true);
      setError('');
      const { data } = await api.get('/tickets', { params: { status } });
      setTickets(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load schedule tickets.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets(ticketFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketFilter]);

  const openReviewModal = async (t) => {
    setSelectedTicket(t);
    setDraftCourses(Array.isArray(t.courses) ? t.courses : []);
    setEditingCourses(false);
    setCourseToAdd('');
    setDecisionNote('');
    setError('');
    if (catalogCourses.length === 0) {
      try {
        const { data } = await api.get('/courses');
        if (Array.isArray(data)) setCatalogCourses(data);
      } catch {
        // non-blocking: advisor can still approve/reject even if catalog dropdown fails to load
      }
    }
  };

  const handleSaveChanges = async (alsoApprove = false) => {
    if (!selectedTicket) return;
    if (draftCourses.length === 0) {
      setError('Select at least one course in the schedule.');
      return;
    }
    try {
      setDeciding(true);
      setError('');
      const { data: updated } = await api.put(`/tickets/${selectedTicket.id}`, {
        courseCodes: draftCourses.map((c) => c.code),
        note: decisionNote,
      });
      if (alsoApprove) {
        await api.post(`/tickets/${selectedTicket.id}/approve`, { note: decisionNote });
        setFeedback(`Ticket #${selectedTicket.id} updated and approved — courses registered for ${selectedTicket.studentName}.`);
        setSelectedTicket(null);
        setEditingCourses(false);
        setDecisionNote('');
      } else {
        setSelectedTicket(updated);
        setDraftCourses(updated.courses || []);
        setEditingCourses(false);
        setFeedback(`Ticket #${selectedTicket.id} courses updated (${updated.dangerLevel} risk · ${updated.creditHours} cr).`);
      }
      await loadTickets(ticketFilter);
      window.dispatchEvent(new Event('tickets-updated'));
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update schedule courses.');
    } finally {
      setDeciding(false);
    }
  };

  const handleAddCourse = () => {
    if (!courseToAdd) return;
    if (draftCourses.some((c) => c.code === courseToAdd)) return;
    const found = catalogCourses.find((c) => (c.code || c.id) === courseToAdd);
    if (!found) return;
    setDraftCourses((prev) => [
      ...prev,
      { code: found.code || found.id, title: found.title, creditHours: found.creditHours },
    ]);
    setCourseToAdd('');
  };

  const handleDecision = async (approve) => {
    if (!selectedTicket) return;
    try {
      setDeciding(true);
      setError('');
      const url = approve
        ? `/tickets/${selectedTicket.id}/approve`
        : `/tickets/${selectedTicket.id}/reject`;
      await api.post(url, { note: decisionNote });
      setFeedback(
        approve
          ? `Ticket #${selectedTicket.id} approved — courses registered for ${selectedTicket.studentName}.`
          : `Ticket #${selectedTicket.id} rejected.`
      );
      setSelectedTicket(null);
      setDecisionNote('');
      await loadTickets(ticketFilter);
      window.dispatchEvent(new Event('tickets-updated'));
    } catch (err) {
      setError(err.response?.data?.message || 'Could not process ticket decision.');
    } finally {
      setDeciding(false);
    }
  };

  return (
    <div>
      <div className="flex-between" style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ color: 'var(--primary)', fontSize: '1.85rem' }}>
          Schedule Approval Tickets
        </h2>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => loadTickets(ticketFilter)}
          disabled={loading}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="roadmap-filter-group" style={{ marginBottom: '1.25rem' }}>
        {['PENDING', 'APPROVED', 'REJECTED', 'ALL'].map((st) => (
          <button
            key={st}
            type="button"
            className={`roadmap-filter-btn ${ticketFilter === st ? 'active' : ''}`}
            onClick={() => setTicketFilter(st)}
          >
            {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
          </button>
        ))}
      </div>

      {feedback && (
        <div style={{ background: '#d1fae5', color: '#065f46', padding: '0.85rem 1rem', borderRadius: '8px', marginBottom: '1rem', fontWeight: '600' }}>
          {feedback}
        </div>
      )}
      {error && (
        <div style={{ background: '#fee2e2', color: '#991b1b', padding: '0.85rem 1rem', borderRadius: '8px', marginBottom: '1rem', fontWeight: '600' }}>
          {error}
        </div>
      )}

      <div className="semester-section">
        <div className="semester-section-header">
          <div className="semester-section-title">Advisor Approval Queue</div>
          <span className="semester-badge">{tickets.length} Ticket{tickets.length === 1 ? '' : 's'}</span>
        </div>

        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading schedule tickets...</p>
        ) : tickets.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No {ticketFilter.toLowerCase()} schedule tickets found.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Priority</th>
                <th>Risk</th>
                <th>Student</th>
                <th>Term</th>
                <th>Credits</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id}>
                  <td style={{ fontWeight: '700', color: 'var(--primary)' }}>#{t.id}</td>
                  <td style={{ fontWeight: '700' }}>{t.priority}</td>
                  <td>
                    <span style={{ ...dangerBadgeStyle(t.dangerLevel), padding: '0.2rem 0.65rem', borderRadius: '999px', fontWeight: '700', fontSize: '0.8rem' }}>
                      {t.dangerLevel}
                    </span>
                  </td>
                  <td>{t.studentName} ({t.studentId})</td>
                  <td>{t.term}</td>
                  <td>{t.creditHours} cr</td>
                  <td>
                    <span style={{ ...statusBadgeStyle(t.status), padding: '0.2rem 0.65rem', borderRadius: '999px', fontWeight: '700', fontSize: '0.8rem' }}>
                      {t.status}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '0.35rem 0.85rem', fontSize: '0.84rem' }}
                      onClick={() => openReviewModal(t)}
                    >
                      Review
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selectedTicket && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '620px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem' }}>
              <h3 style={{ margin: 0 }}>
                Ticket #{selectedTicket.id} — {selectedTicket.studentName} ({selectedTicket.studentId})
              </h3>
              <span style={{ ...dangerBadgeStyle(selectedTicket.dangerLevel), padding: '0.25rem 0.75rem', borderRadius: '999px', fontWeight: '700', fontSize: '0.82rem', flexShrink: 0 }}>
                {selectedTicket.dangerLevel} · {selectedTicket.priority}
              </span>
            </div>

            <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
              <strong>Term:</strong> {selectedTicket.term} &nbsp;|&nbsp; <strong>Total:</strong>{' '}
              {editingCourses
                ? draftCourses.reduce((sum, c) => sum + (c.creditHours || 0), 0)
                : selectedTicket.creditHours}{' '}
              credits
            </p>

            <div style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                <span style={{ fontWeight: '700', color: 'var(--primary)' }}>Proposed Courses</span>
                {selectedTicket.status === 'PENDING' && !editingCourses && (
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: '0.25rem 0.7rem', fontSize: '0.8rem', background: '#edf2f7', color: 'var(--primary)', fontWeight: '600' }}
                    onClick={() => {
                      setDraftCourses(Array.isArray(selectedTicket.courses) ? selectedTicket.courses : []);
                      setEditingCourses(true);
                      setError('');
                    }}
                  >
                    Change Courses
                  </button>
                )}
              </div>

              {!editingCourses ? (
                <ul style={{ paddingLeft: '1.25rem', lineHeight: '1.7' }}>
                  {(selectedTicket.courses || []).map((c) => (
                    <li key={c.code}>
                      <strong>{c.code}</strong> — {c.title} ({c.creditHours} cr)
                    </li>
                  ))}
                </ul>
              ) : (
                <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', padding: '0.75rem', background: '#f8fafc' }}>
                  {draftCourses.length === 0 ? (
                    <p style={{ color: 'var(--text-muted)', margin: '0 0 0.5rem' }}>No courses selected.</p>
                  ) : (
                    <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 0.75rem', display: 'grid', gap: '0.4rem' }}>
                      {draftCourses.map((c) => (
                        <li
                          key={c.code}
                          style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            background: '#fff', padding: '0.4rem 0.65rem', borderRadius: '6px', border: '1px solid #e2e8f0',
                          }}
                        >
                          <span style={{ fontSize: '0.9rem' }}>
                            <strong>{c.code}</strong> — {c.title} ({c.creditHours} cr)
                          </span>
                          <button
                            type="button"
                            onClick={() => setDraftCourses((prev) => prev.filter((x) => x.code !== c.code))}
                            style={{ background: '#fee2e2', color: '#991b1b', border: 'none', borderRadius: '6px', padding: '0.2rem 0.55rem', cursor: 'pointer', fontWeight: '700' }}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <select
                      className="form-control"
                      value={courseToAdd}
                      onChange={(e) => setCourseToAdd(e.target.value)}
                      style={{ flex: 1 }}
                    >
                      <option value="">-- Add a catalog course --</option>
                      {catalogCourses
                        .filter((c) => !draftCourses.some((d) => d.code === (c.code || c.id)))
                        .map((c) => {
                          const code = c.code || c.id;
                          return (
                            <option key={code} value={code}>
                              {code} — {c.title} ({c.creditHours} cr)
                            </option>
                          );
                        })}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '0.45rem 0.85rem', whiteSpace: 'nowrap' }}
                      onClick={handleAddCourse}
                      disabled={!courseToAdd}
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div style={{ background: 'var(--primary-light)', borderRadius: '10px', padding: '0.85rem 1rem', marginBottom: '1rem' }}>
              <div style={{ fontWeight: '700', color: 'var(--primary)', marginBottom: '0.35rem', fontSize: '0.88rem' }}>
                Risk & Priority Notes
              </div>
              <ul style={{ paddingLeft: '1.25rem', fontSize: '0.9rem', margin: 0 }}>
                {(selectedTicket.reasons || []).map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>

            {error && (
              <div style={{ background: '#fee2e2', color: '#991b1b', padding: '0.7rem 0.9rem', borderRadius: '8px', marginBottom: '1rem', fontSize: '0.9rem', fontWeight: '600' }}>
                {error}
              </div>
            )}

            {selectedTicket.status === 'PENDING' && (
              <div className="form-group">
                <label>Advisor Note (optional)</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Optional comment for this decision..."
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                />
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', flexWrap: 'wrap' }}>
              {selectedTicket.status === 'PENDING' && editingCourses && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={deciding || draftCourses.length === 0}
                    onClick={() => handleSaveChanges(true)}
                  >
                    {deciding ? 'Saving...' : 'Save & Approve'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ background: '#e2e8f0', color: 'var(--primary)', fontWeight: '600' }}
                    disabled={deciding || draftCourses.length === 0}
                    onClick={() => handleSaveChanges(false)}
                  >
                    Save Changes
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ background: '#edf2f7', color: '#4a5568' }}
                    disabled={deciding}
                    onClick={() => {
                      setEditingCourses(false);
                      setDraftCourses(Array.isArray(selectedTicket.courses) ? selectedTicket.courses : []);
                      setError('');
                    }}
                  >
                    Cancel Edit
                  </button>
                </>
              )}
              {selectedTicket.status === 'PENDING' && !editingCourses && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={deciding}
                    onClick={() => handleDecision(true)}
                  >
                    {deciding ? 'Applying...' : 'Approve & Apply Schedule'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={deciding}
                    onClick={() => handleDecision(false)}
                  >
                    Reject
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn"
                style={{ backgroundColor: '#e2e8f0', color: '#4a5568', marginLeft: 'auto' }}
                onClick={() => setSelectedTicket(null)}
                disabled={deciding}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
