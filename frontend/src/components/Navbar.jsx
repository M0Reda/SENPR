import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import authService, { getPortalHomePath } from '../services/authService';
import api from '../services/api';
import NotificationBell from './NotificationBell';
import { onSessionChange } from '../services/session';

const Navbar = () => {
  const navigate = useNavigate();
  const [, setSessionTick] = useState(0);

  useEffect(() => onSessionChange(() => setSessionTick((n) => n + 1)), []);

  const isAuthenticated = authService.isAuthenticated();
  const user = isAuthenticated ? authService.getUser() : null;
  const role = user?.role;
  const portalHomePath = getPortalHomePath(role);
  const portalTitle = role ? `${role} Portal` : '';

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [showProfileDetails, setShowProfileDetails] = useState(false);
  const [profile, setProfile] = useState(null);
  const [pendingTickets, setPendingTickets] = useState(0);
  const dropdownRef = useRef(null);

  useEffect(() => {
    if (!isAuthenticated || !role) {
      setProfile(null);
      setPendingTickets(0);
      return;
    }

    if (role === 'Student') {
      api.get('/students')
        .then((res) => {
          if (Array.isArray(res.data) && res.data.length > 0) setProfile(res.data[0]);
        })
        .catch(() => {});
    } else if (['Instructor', 'Professor', 'Advisor'].includes(role)) {
      api.get('/instructors')
        .then((res) => {
          if (Array.isArray(res.data) && res.data.length > 0) setProfile(res.data[0]);
        })
        .catch(() => {});
    } else if (role === 'Admin' && user?.id) {
      api.get(`/users/${user.id}`)
        .then((res) => setProfile(res.data))
        .catch(() => {});
    }

    const fetchPendingCount = () => {
      if (role === 'Advisor' || role === 'Admin') {
        api.get('/tickets', { params: { status: 'PENDING' } })
          .then((res) => setPendingTickets(Array.isArray(res.data) ? res.data.length : 0))
          .catch(() => {});
      }
    };
    fetchPendingCount();
    window.addEventListener('tickets-updated', fetchPendingCount);
    return () => window.removeEventListener('tickets-updated', fetchPendingCount);
  }, [isAuthenticated, role, user?.id]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = () => {
    setDropdownOpen(false);
    authService.logout(); // revokes the refresh token on the server, then goes to /login
  };

  const handleBrandClick = () => {
    if (isAuthenticated) {
      window.dispatchEvent(new Event('portal-go-home'));
    }
  };

  return (
    <nav className="navbar">
      <Link
        to={isAuthenticated ? portalHomePath : '/'}
        onClick={handleBrandClick}
        className="navbar-brand-container"
      >
        <img src="/logo.png" alt="Vanguard University" className="navbar-logo" />
        {portalTitle && (
          <>
            <span className="navbar-brand-divider" />
            <span className="navbar-portal-title">{portalTitle}</span>
          </>
        )}
      </Link>

      <div className="navbar-links">
        {isAuthenticated && (role === 'Advisor' || role === 'Admin') && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.45rem 0.95rem', fontSize: '0.86rem', gap: '0.45rem' }}
            onClick={() => {
              const target =
                role === 'Admin'
                  ? '/admin-dashboard?tab=tickets'
                  : '/advisor-dashboard?tab=schedule-tickets';
              navigate(target);
              window.dispatchEvent(new Event('portal-open-tickets'));
            }}
          >
            <span>Schedule Tickets</span>
            {pendingTickets > 0 && (
              <span style={{ background: '#ffffff', color: 'var(--primary)', borderRadius: '999px', padding: '0.05rem 0.5rem', fontSize: '0.76rem', fontWeight: '800' }}>
                {pendingTickets}
              </span>
            )}
          </button>
        )}
        {isAuthenticated ? (
          <>
            <NotificationBell />
            <div className="profile-menu-wrapper" ref={dropdownRef}>
              <button
                type="button"
                className="profile-avatar-btn"
                onClick={() => setDropdownOpen((prev) => !prev)}
                aria-label="Account menu"
                title="My Profile & Account"
              >
                <svg viewBox="0 0 24 24" className="profile-avatar-svg" fill="currentColor" aria-hidden="true">
                  <path d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2c-3.33 0-10 1.67-10 5v2h20v-2c0-3.33-6.67-5-10-5z" />
                </svg>
                <span className="profile-avatar-badge">▾</span>
              </button>

              {dropdownOpen && (
                <div className="profile-dropdown">
                  <div className="profile-dropdown-header">
                    <div className="profile-dropdown-avatar">
                      <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
                        <path d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2c-3.33 0-10 1.67-10 5v2h20v-2c0-3.33-6.67-5-10-5z" />
                      </svg>
                    </div>
                    <div>
                      <div className="profile-dropdown-name">{profile?.fullName || user?.fullName}</div>
                      <div className="profile-dropdown-id">
                        {role} · ID: {profile?.universityId || profile?.id || user?.id}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="profile-dropdown-item"
                    onClick={() => setShowProfileDetails((prev) => !prev)}
                  >
                    <span>My Profile</span>
                    <span>{showProfileDetails ? '▴' : '▾'}</span>
                  </button>

                  {showProfileDetails && (
                    <div className="profile-details-box">
                      <div className="profile-detail-row">
                        <span className="profile-detail-label">Name</span>
                        <span>{profile?.fullName || user?.fullName}</span>
                      </div>
                      <div className="profile-detail-row">
                        <span className="profile-detail-label">ID</span>
                        <span>{profile?.universityId || profile?.id || user?.id}</span>
                      </div>
                      <div className="profile-detail-row">
                        <span className="profile-detail-label">Role</span>
                        <span>{role}</span>
                      </div>
                      <div className="profile-detail-row">
                        <span className="profile-detail-label">Email</span>
                        <span style={{ wordBreak: 'break-all' }}>{profile?.email || 'N/A'}</span>
                      </div>

                      {role === 'Student' && (
                        <>
                          <div className="profile-detail-row">
                            <span className="profile-detail-label">Major</span>
                            <span>{profile?.major || 'Computer Engineering'}</span>
                          </div>
                          <div className="profile-detail-row">
                            <span className="profile-detail-label">Level</span>
                            <span>
                              {profile
                                ? `Semester ${profile.currentSemesterLevel} (${profile.enrollmentPhase})`
                                : 'N/A'}
                            </span>
                          </div>
                          <div className="profile-detail-row">
                            <span className="profile-detail-label">Advisor</span>
                            <span>{profile?.advisorName || 'N/A'}</span>
                          </div>
                        </>
                      )}

                      {['Instructor', 'Professor', 'Advisor'].includes(role) && (
                        <>
                          <div className="profile-detail-row">
                            <span className="profile-detail-label">Department</span>
                            <span>{profile?.department || 'Computer Engineering'}</span>
                          </div>
                          {profile?.profile?.officeLocation && (
                            <div className="profile-detail-row">
                              <span className="profile-detail-label">Office</span>
                              <span>{profile.profile.officeLocation}</span>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  <Link
                    to="/account"
                    className="profile-dropdown-item"
                    onClick={() => setDropdownOpen(false)}
                    style={{ textDecoration: 'none' }}
                  >
                    <span>Account &amp; Security</span>
                    <span>›</span>
                  </Link>

                  <div className="profile-dropdown-divider" />

                  <button
                    type="button"
                    className="profile-dropdown-item profile-dropdown-logout"
                    onClick={handleLogout}
                  >
                    <span>Log Out</span>
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <Link to="/login">Login</Link>
            <Link to="/register">Register</Link>
          </>
        )}
      </div>
    </nav>
  );
};

export default Navbar;
