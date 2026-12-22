import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api, { getErrorMessage } from '../services/api';
import authService, { getPortalHomePath } from '../services/authService';
import PasswordStrength, { isStrongPassword } from '../components/PasswordStrength';
import { toast } from '../services/toast';

const formatDate = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

const Account = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const forced = params.get('force') === '1' || authService.mustChangePassword();

  const [profile, setProfile] = useState(null);
  const [personalEmail, setPersonalEmail] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [showPw, setShowPw] = useState(false);
  const [pwError, setPwError] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  useEffect(() => {
    api.get('/account/me')
      .then((res) => {
        setProfile(res.data);
        setPersonalEmail(res.data.personalEmail || '');
      })
      .catch((err) => toast.error(getErrorMessage(err, 'Could not load your account.')));
  }, []);

  const saveEmail = async (e) => {
    e.preventDefault();
    setSavingEmail(true);
    try {
      const res = await api.put('/account/me', { personalEmail });
      setProfile(res.data);
      toast.success('Contact email updated.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSavingEmail(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    if (!isStrongPassword(pw.next)) return setPwError('The new password does not meet all the requirements.');
    if (pw.next !== pw.confirm) return setPwError('The two new passwords do not match.');

    setSavingPw(true);
    try {
      await authService.changePassword(pw.current, pw.next);
      toast.success('Password changed. Please sign in with your new password.', 6000);
      // All sessions were revoked on the server, including this one.
      setTimeout(() => authService.logout(), 1200);
    } catch (err) {
      setPwError(getErrorMessage(err));
      setSavingPw(false);
    }
  };

  const role = authService.getUser()?.role;

  return (
    <div className="account-page">
      <div className="account-header">
        <h1>Account &amp; Security</h1>
        {!forced && (
          <button type="button" className="btn btn-secondary" onClick={() => navigate(getPortalHomePath(role))}>
            ← Back to portal
          </button>
        )}
      </div>

      {forced && (
        <div className="alert alert-warning">
          <strong>Set your own password.</strong> Your account is using a temporary password from the administration.
          Choose a new password to continue.
        </div>
      )}

      <div className="account-grid">
        {!forced && (
          <section className="card account-card">
            <h2>Profile</h2>
            {!profile ? (
              <div className="skeleton-lines"><div /><div /><div /><div /></div>
            ) : (
              <>
                <dl className="account-details">
                  <dt>Name</dt><dd>{profile.fullName}</dd>
                  <dt>University ID</dt><dd>{profile.id}</dd>
                  <dt>Role</dt><dd>{profile.role}</dd>
                  <dt>University email</dt><dd>{profile.universityEmail}</dd>
                  <dt>Account status</dt><dd><span className={`status-pill status-${profile.status.toLowerCase()}`}>{profile.status}</span></dd>
                  <dt>Last sign-in</dt><dd>{formatDate(profile.lastLoginAt)}</dd>
                  <dt>Password changed</dt><dd>{formatDate(profile.passwordChangedAt)}</dd>
                </dl>

                <form onSubmit={saveEmail} style={{ marginTop: '1.25rem' }}>
                  <div className="form-group">
                    <label>Personal contact email</label>
                    <input
                      type="email"
                      className="form-control"
                      value={personalEmail}
                      onChange={(e) => setPersonalEmail(e.target.value)}
                      required
                      maxLength={120}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={savingEmail || personalEmail === profile.personalEmail}>
                    {savingEmail ? 'Saving…' : 'Save email'}
                  </button>
                </form>
              </>
            )}
          </section>
        )}

        <section className="card account-card">
          <h2>Change password</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1rem', fontSize: '0.92rem' }}>
            Changing your password signs you out on every device.
          </p>
          {pwError && <div className="alert alert-error">{pwError}</div>}
          <form onSubmit={changePassword}>
            <div className="form-group">
              <label>{forced ? 'Temporary password' : 'Current password'}</label>
              <input
                type={showPw ? 'text' : 'password'}
                className="form-control"
                value={pw.current}
                onChange={(e) => setPw({ ...pw, current: e.target.value })}
                autoComplete="current-password"
                required
              />
            </div>
            <div className="form-group">
              <label>New password</label>
              <input
                type={showPw ? 'text' : 'password'}
                className="form-control"
                value={pw.next}
                onChange={(e) => setPw({ ...pw, next: e.target.value })}
                autoComplete="new-password"
                required
              />
            </div>
            <PasswordStrength password={pw.next} />
            <div className="form-group" style={{ marginTop: '1rem' }}>
              <label>Confirm new password</label>
              <input
                type={showPw ? 'text' : 'password'}
                className="form-control"
                value={pw.confirm}
                onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
                autoComplete="new-password"
                required
              />
              {pw.confirm && pw.confirm !== pw.next && (
                <small style={{ color: '#e53e3e' }}>Passwords do not match.</small>
              )}
            </div>
            <label className="checkbox-row">
              <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} /> Show passwords
            </label>
            <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '1rem' }} disabled={savingPw}>
              {savingPw ? 'Updating…' : 'Change password'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};

export default Account;
