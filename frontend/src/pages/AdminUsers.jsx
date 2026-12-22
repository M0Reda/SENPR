import { useCallback, useEffect, useState } from 'react';
import api, { getErrorMessage } from '../services/api';
import authService from '../services/authService';
import { toast } from '../services/toast';
import TempPasswordModal from '../components/TempPasswordModal';

const ROLES = ['Admin', 'Advisor', 'Professor', 'Student'];
const EMPTY_FORM = { userId: '', fullName: '', role: 'Student', email: '', major: '', department: '' };

const useDebounced = (value, delay = 350) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
};

const AdminUsers = () => {
  const me = authService.getUser();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], totalCount: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [tempPw, setTempPw] = useState(null); // { userId, password, title }
  const [confirm, setConfirm] = useState(null); // { text, action }

  const debouncedSearch = useDebounced(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/admin/users', {
        params: { search: debouncedSearch || undefined, role: role || undefined, status: status || undefined, page, pageSize: 15 },
      });
      setData(res.data);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load users.'));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, role, status, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [debouncedSearch, role, status]);

  const runAction = async (userId, fn, successMsg) => {
    setBusyId(userId);
    try {
      const res = await fn();
      if (successMsg) toast.success(successMsg);
      await load();
      return res;
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const toggleStatus = (u) => {
    const next = u.status === 'Active' ? 'Suspended' : 'Active';
    setConfirm({
      text: next === 'Suspended'
        ? `Suspend ${u.fullName} (${u.id})? They will be signed out and cannot sign in until re-activated.`
        : `Re-activate ${u.fullName} (${u.id})?`,
      danger: next === 'Suspended',
      action: () => runAction(u.id, () => api.put(`/admin/users/${encodeURIComponent(u.id)}/status`, { status: next }),
        next === 'Suspended' ? 'Account suspended.' : 'Account activated.'),
    });
  };

  const resetPassword = (u) => {
    setConfirm({
      text: `Reset the password for ${u.fullName} (${u.id})? Their current password will stop working and they will be signed out.`,
      danger: true,
      action: async () => {
        const res = await runAction(u.id, () => api.post(`/admin/users/${encodeURIComponent(u.id)}/reset-password`));
        if (res?.data) setTempPw({ userId: u.id, password: res.data.temporaryPassword, title: 'Password reset' });
      },
    });
  };

  const unlock = (u) => runAction(u.id, () => api.post(`/admin/users/${encodeURIComponent(u.id)}/unlock`), 'Account unlocked.');

  const createUser = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const payload = { ...form, email: form.email || null, major: form.major || null, department: form.department || null };
      const res = await api.post('/admin/users', payload);
      setShowCreate(false);
      setForm(EMPTY_FORM);
      setTempPw({ userId: res.data.user.id, password: res.data.temporaryPassword, title: 'Account created' });
      toast.success(`${res.data.user.role} account ${res.data.user.id} created.`);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not create the account.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ color: 'var(--primary)', fontSize: '1.85rem', margin: 0 }}>User Accounts</h2>
          <p style={{ color: 'var(--text-muted)', margin: '0.25rem 0 0' }}>
            {data.totalCount.toLocaleString()} account{data.totalCount === 1 ? '' : 's'} found
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>+ New account</button>
      </div>

      <div className="filter-bar">
        <input
          className="form-control"
          placeholder="Search by name, ID or email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="form-control" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select className="form-control" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          <option value="Active">Active</option>
          <option value="Suspended">Suspended</option>
          <option value="Locked">Locked (failed logins)</option>
        </select>
      </div>

      <div className="table-card">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Role</th>
              <th>Status</th>
              <th>Last sign-in</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && data.items.length === 0 ? (
              [...Array(6)].map((_, i) => (
                <tr key={i} className="skeleton-row"><td colSpan={6}><div /></td></tr>
              ))
            ) : data.items.length === 0 ? (
              <tr><td colSpan={6} className="empty-cell">No accounts match these filters.</td></tr>
            ) : (
              data.items.map((u) => (
                <tr key={u.id} style={{ opacity: busyId === u.id ? 0.5 : 1 }}>
                  <td style={{ fontWeight: 700, color: 'var(--primary)' }}>{u.id}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{u.fullName}</div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{u.email}</div>
                  </td>
                  <td><span className={`role-pill role-${(u.role === 'Instructor' ? 'Professor' : u.role).toLowerCase()}`}>{u.role === 'Instructor' ? 'Professor' : u.role}</span></td>
                  <td>
                    <span className={`status-pill status-${u.status.toLowerCase()}`}>{u.status}</span>
                    {u.isLocked && <span className="status-pill status-locked" style={{ marginLeft: 4 }}>Locked</span>}
                    {u.mustChangePassword && <span className="status-pill status-pending" style={{ marginLeft: 4 }} title="Has a temporary password">Temp pw</span>}
                  </td>
                  <td style={{ fontSize: '0.88rem' }}>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}</td>
                  <td>
                    <div className="row-actions">
                      {u.isLocked && (
                        <button type="button" className="btn-link" onClick={() => unlock(u)} disabled={busyId === u.id}>Unlock</button>
                      )}
                      <button type="button" className="btn-link" onClick={() => resetPassword(u)} disabled={busyId === u.id}>Reset password</button>
                      {u.id !== me?.id && (
                        <button
                          type="button"
                          className={`btn-link ${u.status === 'Active' ? 'danger' : ''}`}
                          onClick={() => toggleStatus(u)}
                          disabled={busyId === u.id}
                        >
                          {u.status === 'Active' ? 'Suspend' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </td>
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

      {showCreate && (
        <div className="modal-overlay" onClick={() => setShowCreate(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <h3>New account</h3>
            <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
              A temporary password is generated for you to give to the user. They must change it at first sign-in.
            </p>
            <form onSubmit={createUser}>
              <div className="form-row-2">
                <div className="form-group">
                  <label>University ID</label>
                  <input className="form-control" value={form.userId} required pattern="[A-Za-z0-9._\-]{3,20}"
                    title="3–20 letters, numbers, dots, dashes or underscores"
                    onChange={(e) => setForm({ ...form, userId: e.target.value })} placeholder="e.g. EMP100200" />
                </div>
                <div className="form-group">
                  <label>Role</label>
                  <select className="form-control" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label>Full name</label>
                <input className="form-control" value={form.fullName} required maxLength={100}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
              </div>
              <div className="form-group">
                <label>University email <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional — generated from the ID)</span></label>
                <input type="email" className="form-control" value={form.email} maxLength={120}
                  onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              {form.role === 'Student' && (
                <div className="form-group">
                  <label>Major</label>
                  <input className="form-control" value={form.major} placeholder="Computer Engineering"
                    onChange={(e) => setForm({ ...form, major: e.target.value })} />
                </div>
              )}
              {(form.role === 'Advisor' || form.role === 'Professor') && (
                <div className="form-group">
                  <label>Department</label>
                  <input className="form-control" value={form.department} placeholder="Computer Engineering"
                    onChange={(e) => setForm({ ...form, department: e.target.value })} />
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={creating}>{creating ? 'Creating…' : 'Create account'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirm && (
        <div className="modal-overlay" onClick={() => setConfirm(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <h3>Are you sure?</h3>
            <p style={{ color: 'var(--text-main)' }}>{confirm.text}</p>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirm(null)}>Cancel</button>
              <button
                type="button"
                className={`btn ${confirm.danger ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => { const a = confirm.action; setConfirm(null); a(); }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      <TempPasswordModal
        userId={tempPw?.userId}
        password={tempPw?.password}
        title={tempPw?.title}
        onClose={() => setTempPw(null)}
      />
    </div>
  );
};

export default AdminUsers;
