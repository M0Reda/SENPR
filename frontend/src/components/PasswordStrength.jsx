export const passwordChecks = (p = '') => ({
  length: p.length >= 8,
  upper: /[A-Z]/.test(p),
  lower: /[a-z]/.test(p),
  number: /[0-9]/.test(p),
  special: /[^A-Za-z0-9]/.test(p),
});

export const isStrongPassword = (p) => Object.values(passwordChecks(p)).every(Boolean);

const LABELS = {
  length: '8+ characters',
  upper: 'Uppercase letter',
  lower: 'Lowercase letter',
  number: 'Number',
  special: 'Symbol (e.g. !@#$)',
};

const LEVELS = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Strong'];
const COLORS = ['#e53e3e', '#e53e3e', '#dd6b20', '#d69e2e', '#38a169', '#38a169'];

/** Live checklist + strength bar for a password the user is typing. */
const PasswordStrength = ({ password }) => {
  const checks = passwordChecks(password);
  const score = Object.values(checks).filter(Boolean).length;

  return (
    <div className="password-strength">
      <div className="password-strength-bar">
        <div style={{ width: `${(score / 5) * 100}%`, background: COLORS[score] }} />
      </div>
      <div className="password-strength-label" style={{ color: COLORS[score] }}>
        {password ? LEVELS[score] : 'Password requirements'}
      </div>
      <ul className="password-checklist">
        {Object.entries(LABELS).map(([key, label]) => (
          <li key={key} className={checks[key] ? 'ok' : ''}>
            <span>{checks[key] ? '✓' : '○'}</span> {label}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default PasswordStrength;
