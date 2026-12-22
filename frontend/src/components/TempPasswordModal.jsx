import { useState } from 'react';

/** Shows a one-time temporary password so an admin can hand it to the user. */
const TempPasswordModal = ({ userId, password, onClose, title = 'Temporary password' }) => {
  const [copied, setCopied] = useState(false);
  if (!password) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <h3>{title}</h3>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
          Give this password to <strong>{userId}</strong>. It is shown only once — they will be asked to choose
          their own password the first time they sign in.
        </p>
        <div className="temp-password-box">
          <code>{password}</code>
          <button type="button" className="btn btn-secondary" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
          <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
};

export default TempPasswordModal;
