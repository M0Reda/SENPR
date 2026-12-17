import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import authService from '../services/authService';
import Courses from './Courses';
import Instructors from './Instructors';
import Students from './Students';
import ScheduleTicketsPanel from '../components/ScheduleTicketsPanel';

const AdminDashboard = () => {
  const location = useLocation();
  // 'home' | 'courses' | 'instructors' | 'students' | 'tickets'
  const [activeService, setActiveService] = useState(() =>
    new URLSearchParams(window.location.search).get('tab') === 'tickets' ? 'tickets' : 'home'
  );
  const user = authService.getUser();

  useEffect(() => {
    const goHome = () => setActiveService('home');
    const openTickets = () => setActiveService('tickets');
    window.addEventListener('portal-go-home', goHome);
    window.addEventListener('portal-open-tickets', openTickets);
    return () => {
      window.removeEventListener('portal-go-home', goHome);
      window.removeEventListener('portal-open-tickets', openTickets);
    };
  }, []);

  useEffect(() => {
    if (new URLSearchParams(location.search).get('tab') === 'tickets') {
      setActiveService('tickets');
    }
  }, [location.search]);

  return (
    <div className="student-portal-shell">
      {/* FIXED LEFT SIDEBAR */}
      <aside className="portal-sidebar">
        <div className="portal-sidebar-title">Admin Services</div>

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
          className={`portal-sidebar-btn ${activeService === 'courses' ? 'active' : ''}`}
          onClick={() => setActiveService('courses')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
          <span>Courses Management</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'instructors' ? 'active' : ''}`}
          onClick={() => setActiveService('instructors')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="7" r="4" />
            <path d="M5.5 21a6.5 6.5 0 0 1 13 0" />
          </svg>
          <span>Faculty & Staff</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'students' ? 'active' : ''}`}
          onClick={() => setActiveService('students')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
          <span>Students Directory</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'tickets' ? 'active' : ''}`}
          onClick={() => setActiveService('tickets')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 11l3 3L22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
          <span>Schedule Tickets</span>
        </button>
      </aside>

      {/* MAIN CONTENT */}
      <main className="portal-main">
        {activeService === 'home' && (
          <div className="services-home-wrapper">
            <div className="services-home-header">
              <h1>Welcome, {user?.fullName || 'Administrator'}</h1>
              <p>Select an administrative service below or from the left menu.</p>
            </div>

            <div className="services-big-grid">
              <button type="button" className="service-big-card" onClick={() => setActiveService('courses')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                  </svg>
                </div>
                <h2>Courses Management</h2>
                <p>Create, edit, search, and manage the university course catalog.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('instructors')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <circle cx="12" cy="7" r="4" />
                    <path d="M5.5 21a6.5 6.5 0 0 1 13 0" />
                  </svg>
                </div>
                <h2>Faculty & Staff</h2>
                <p>Manage Professors, Instructors, Advisors, departments, and office locations.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('students')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <h2>Students Directory</h2>
                <p>Browse all 1,000 students, register new accounts, and enroll students in courses.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('tickets')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M9 11l3 3L22 4" />
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                  </svg>
                </div>
                <h2>Schedule Tickets</h2>
                <p>Review and approve Pixie schedule proposals submitted by students.</p>
              </button>
            </div>
          </div>
        )}

        {activeService === 'courses' && <Courses />}
        {activeService === 'instructors' && <Instructors />}
        {activeService === 'students' && <Students />}
        {activeService === 'tickets' && <ScheduleTicketsPanel />}
      </main>
    </div>
  );
};

export default AdminDashboard;
