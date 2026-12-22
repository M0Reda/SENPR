import { useCallback, useEffect, useState } from 'react';
import api, { getErrorMessage } from '../services/api';
import { toast } from '../services/toast';

const EVENT_TYPES = [
  'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGIN_BLOCKED', 'ACCOUNT_LOCKED', 'LOGOUT', 'REGISTERED',
  'PASSWORD_CHANGED', 'PASSWORD_RESET', 'USER_CREATED', 'USER_STATUS_CHANGED', 'PROFILE_UPDATED', 'REFRESH_TOKEN_REUSE',
];

const severity = (type) => {
  if (['ACCOUNT_LOCKED', 'REFRESH_TOKEN_REUSE', 'LOGIN_BLOCKED'].includes(type)) return 'high';
  if (['LOGIN_FAILED', 'PASSWORD_RESET', 'USER_STATUS_CHANGED'].includes(type)) return 'medium';
  return 'low';
};

const SecurityLog = () => {
  const [stats, setStats] = useState(null);
  const [eventType, setEventType] = useState('');
  const [userId, setUserId] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], totalPages: 0, totalCount: 0 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ev, st] = await Promise.all([
        api.get('/admin/security-events', { params: { eventType: eventType || undefined, userId: userId || undefined, page, pageSize: 20 } }),
        api.get('/admin/stats'),
      ]);
      setData(ev.data);
      setStats(st.data);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load the security log.'));
    } finally {
      setLoading(false);
    }
  }, [eventType, userId, page]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => { setPage(1); }, [eventType, userId]);

  return (
    <div>
      <h2 style={{ color: 'var(--primary)', fontSize: '1.85rem', marginBottom: '1rem' }}>Security Log</h2>

      {stats && (
        <div className="stat-grid">
          <div className="stat-tile"><div className="stat-value">{stats.loginsLast24h}</div><div className="stat-label">Sign-ins (24 h)</div></div>
          <div className={`stat-tile ${stats.failedLoginsLast24h > 20 ? 'warn' : ''}`}><div className="stat-value">{stats.failedLoginsLast24h}</div><div className="stat-label">Failed sign-ins (24 h)</div></div>
          <div className={`stat-tile ${stats.lockedUsers > 0 ? 'warn' : ''}`}><div className="stat-value">{stats.lockedUsers}</div><div className="stat-label">Locked accounts</div></div>
          <div className="stat-tile"><div className="stat-value">{stats.suspendedUsers}</div><div className="stat-label">Suspended accounts</div></div>
        </div>
      )}

      <div className="filter-bar">
        <input className="form-control" placeholder="Filter by user ID…" value={userId} onChange={(e) => setUserId(e.target.value)} />
        <select className="form-control" value={eventType} onChange={(e) => setEventType(e.target.value)}>
          <option value="">All events</option>
          {EVENT_TYPES.map((t) => <option key={t} value={t}>{t.replaceAll('_', ' ').toLowerCase()}</option>)}
        </select>
        <button type="button" className="btn btn-secondary" onClick={load}>Refresh</button>
      </div>

      <div className="table-card">
        <table>
          <thead>
            <tr><th>When</th><th>Event</th><th>User</th><th>Details</th><th>IP address</th></tr>
          </thead>
          <tbody>
            {loading && data.items.length === 0 ? (
              [...Array(6)].map((_, i) => <tr key={i} className="skeleton-row"><td colSpan={5}><div /></td></tr>)
            ) : data.items.length === 0 ? (
              <tr><td colSpan={5} className="empty-cell">No events yet.</td></tr>
            ) : (
              data.items.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '0.88rem' }}>{new Date(e.createdAt).toLocaleString()}</td>
                  <td><span className={`event-pill sev-${severity(e.eventType)}`}>{e.eventType.replaceAll('_', ' ').toLowerCase()}</span></td>
                  <td style={{ fontWeight: 600 }}>{e.userId || '—'}</td>
                  <td style={{ fontSize: '0.9rem' }}>{e.detail || ''}</td>
                  <td style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{e.ipAddress || ''}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data.totalPages > 1 && (
        <div className="pager">
          <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Previous</button>
          <span>Page {page} of {data.totalPages}</span>
          <button type="button" className="btn btn-secondary" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next ›</button>
        </div>
      )}
    </div>
  );
};

export default SecurityLog;
