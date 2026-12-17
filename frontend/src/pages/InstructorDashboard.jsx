import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../services/api';
import Students from './Students';
import ScheduleTicketsPanel from '../components/ScheduleTicketsPanel';

const computeLetterGrade = (total, finalExam) => {
  if (total === null || total === undefined) return null;
  if (finalExam !== null && finalExam !== undefined && finalExam < 12) return 'F';
  if (total >= 97) return 'A+';
  if (total >= 93) return 'A';
  if (total >= 89) return 'A-';
  if (total >= 84) return 'B+';
  if (total >= 80) return 'B';
  if (total >= 76) return 'B-';
  if (total >= 73) return 'C+';
  if (total >= 70) return 'C';
  if (total >= 67) return 'C-';
  if (total >= 64) return 'D+';
  if (total >= 60) return 'D';
  return 'F';
};

const gradeBadgeStyle = (grade) => {
  if (!grade) return { background: '#edf2f7', color: '#4a5568' };
  if (grade.startsWith('A')) return { background: '#d1fae5', color: '#065f46' };
  if (grade.startsWith('B')) return { background: '#dbeafe', color: '#1e40af' };
  if (grade.startsWith('C')) return { background: '#fef3c7', color: '#92400e' };
  if (grade.startsWith('D')) return { background: '#ffedd5', color: '#9a3412' };
  if (grade === 'F') return { background: '#fee2e2', color: '#991b1b' };
  return { background: '#edf2f7', color: '#4a5568' };
};

const InstructorDashboard = () => {
  const location = useLocation();
  // 'home' | 'courses' | 'rosters' | 'students' | 'tickets'
  const [activeService, setActiveService] = useState(() =>
    new URLSearchParams(window.location.search).get('tab') === 'tickets' ? 'tickets' : 'home'
  );
  const [instructor, setInstructor] = useState(null);
  const [courses, setCourses] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Selected course in Grades & Rosters slide bar
  const [selectedCourseCode, setSelectedCourseCode] = useState(null);
  const sliderRef = useRef(null);

  // Edit marks modal state
  const [editingEnrollment, setEditingEnrollment] = useState(null);
  const [marksForm, setMarksForm] = useState({
    seventhWeekScore: '',
    twelfthWeekScore: '',
    prefinalScore: '',
    finalExamScore: ''
  });
  const [savingMarks, setSavingMarks] = useState(false);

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

  const fetchData = async () => {
    try {
      setLoading(true);
      const [instRes, coursesRes, enrollRes] = await Promise.all([
        api.get('/instructors'),
        api.get('/courses'),
        api.get('/enrollments')
      ]);
      const me = instRes.data[0] || null;
      const myCourses = coursesRes.data || [];
      setInstructor(me);
      setCourses(myCourses);
      setEnrollments(enrollRes.data || []);
      if (myCourses.length > 0 && !selectedCourseCode) {
        setSelectedCourseCode(myCourses[0].code);
      }
      setError('');
    } catch (err) {
      setError('Failed to fetch portal data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const enrollmentsByCourse = useMemo(() => {
    const map = new Map();
    for (const e of enrollments) {
      if (!map.has(e.courseCode)) map.set(e.courseCode, []);
      map.get(e.courseCode).push(e);
    }
    return map;
  }, [enrollments]);

  const scrollCourses = (dir) => {
    if (!sliderRef.current) return;
    sliderRef.current.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  const openEditMarks = (enr) => {
    setEditingEnrollment(enr);
    setMarksForm({
      seventhWeekScore: enr.seventhWeekScore ?? '',
      twelfthWeekScore: enr.twelfthWeekScore ?? '',
      prefinalScore: enr.prefinalScore ?? '',
      finalExamScore: enr.finalExamScore ?? ''
    });
  };

  const liveTotal = useMemo(() => {
    const hasAny =
      marksForm.seventhWeekScore !== '' ||
      marksForm.twelfthWeekScore !== '' ||
      marksForm.prefinalScore !== '' ||
      marksForm.finalExamScore !== '';
    if (!hasAny) return null;
    const sum =
      (Number(marksForm.seventhWeekScore) || 0) +
      (Number(marksForm.twelfthWeekScore) || 0) +
      (Number(marksForm.prefinalScore) || 0) +
      (Number(marksForm.finalExamScore) || 0);
    return Math.min(100, Math.max(0, Math.round(sum * 10) / 10));
  }, [marksForm]);

  const liveLetterGrade = useMemo(() => {
    const fin = marksForm.finalExamScore === '' ? null : Number(marksForm.finalExamScore);
    return computeLetterGrade(liveTotal, fin);
  }, [liveTotal, marksForm.finalExamScore]);

  const handleSaveMarks = async (e) => {
    e.preventDefault();
    if (!editingEnrollment) return;
    try {
      setSavingMarks(true);
      const payload = {
        seventhWeekScore: marksForm.seventhWeekScore === '' ? null : Number(marksForm.seventhWeekScore),
        twelfthWeekScore: marksForm.twelfthWeekScore === '' ? null : Number(marksForm.twelfthWeekScore),
        prefinalScore: marksForm.prefinalScore === '' ? null : Number(marksForm.prefinalScore),
        finalExamScore: marksForm.finalExamScore === '' ? null : Number(marksForm.finalExamScore)
      };
      await api.put(`/enrollments/${editingEnrollment.id}`, payload);
      setEditingEnrollment(null);
      fetchData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update marks.');
    } finally {
      setSavingMarks(false);
    }
  };

  if (loading) return <div className="container"><p>Loading portal...</p></div>;
  if (error) return <div className="container"><p style={{ color: 'var(--danger)' }}>{error}</p></div>;
  if (!instructor) return <div className="container"><p>No profile found.</p></div>;

  const activeRoster = selectedCourseCode ? enrollmentsByCourse.get(selectedCourseCode) || [] : [];

  return (
    <div className="student-portal-shell">
      {/* FIXED LEFT SIDEBAR */}
      <aside className="portal-sidebar">
        <div className="portal-sidebar-title">{instructor.role} Services</div>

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
          <span>My Courses</span>
        </button>

        <button
          type="button"
          className={`portal-sidebar-btn ${activeService === 'rosters' ? 'active' : ''}`}
          onClick={() => setActiveService('rosters')}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 19h16" />
            <path d="M7 15v-5" />
            <path d="M12 15V6" />
            <path d="M17 15v-8" />
          </svg>
          <span>Grades & Rosters</span>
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

        {instructor.role === 'Advisor' && (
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
        )}
      </aside>

      {/* MAIN CONTENT */}
      <main className="portal-main">
        {/* 1. HOMEPAGE */}
        {activeService === 'home' && (
          <div className="services-home-wrapper">
            <div className="services-home-header">
              <h1>Welcome, {instructor.fullName}</h1>
              <p>{instructor.role} · {instructor.department} — Select a service below or from the left menu.</p>
            </div>

            <div className="services-big-grid">
              <button type="button" className="service-big-card" onClick={() => setActiveService('courses')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                  </svg>
                </div>
                <h2>My Courses</h2>
                <p>View your {courses.length} assigned Fall 2026/2027 courses, credit hours, and details.</p>
              </button>

              <button type="button" className="service-big-card" onClick={() => setActiveService('rosters')}>
                <div className="service-big-icon">
                  <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M4 19h16" />
                    <path d="M7 15v-5" />
                    <path d="M12 15V5" />
                    <path d="M17 15v-8" />
                  </svg>
                </div>
                <h2>Grades & Rosters</h2>
                <p>Review enrolled students per course and update 7th, 12th, pre-final, and final exam marks.</p>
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
                <p>Search all students, check GPA, credits, academic standings, and advisor assignments.</p>
              </button>

              {instructor.role === 'Advisor' && (
                <button
                  type="button"
                  className="service-big-card"
                  onClick={() => setActiveService('tickets')}
                >
                  <div className="service-big-icon">
                    <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <path d="M9 11l3 3L22 4" />
                      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                    </svg>
                  </div>
                  <h2>Schedule Tickets</h2>
                  <p>Review Pixie schedule proposals sorted by priority and risk level, and approve registrations.</p>
                </button>
              )}
            </div>
          </div>
        )}

        {/* 2. MY COURSES */}
        {activeService === 'courses' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '1.5rem', fontSize: '1.85rem' }}>
              My Assigned Courses (Fall 2026/2027)
            </h2>

            <div className="semester-section">
              <div className="semester-section-header">
                <div className="semester-section-title">Assigned Sections</div>
                <span className="semester-badge">{courses.length} Courses</span>
              </div>

              {courses.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>No courses assigned to you this semester.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Course Code</th>
                      <th>Title</th>
                      <th>Type</th>
                      <th>Term</th>
                      <th>Credits</th>
                      <th>Enrolled</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {courses.map((course) => (
                      <tr key={course.id}>
                        <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{course.code}</td>
                        <td>{course.title}</td>
                        <td>{course.courseType}</td>
                        <td>{course.recommendedTerm}</td>
                        <td>{course.creditHours}</td>
                        <td>{(enrollmentsByCourse.get(course.code) || []).length}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '0.4rem 0.9rem', fontSize: '0.85rem' }}
                            onClick={() => {
                              setSelectedCourseCode(course.code);
                              setActiveService('rosters');
                            }}
                          >
                            View Roster
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* 3. GRADES & ROSTERS */}
        {activeService === 'rosters' && (
          <div>
            <h2 style={{ color: 'var(--primary)', marginBottom: '1.5rem', fontSize: '1.85rem' }}>
              Grades & Rosters
            </h2>

            {courses.length === 0 ? (
              <div className="semester-section">
                <p style={{ color: 'var(--text-muted)' }}>No assigned courses with rosters this semester.</p>
              </div>
            ) : (
              <>
                <div className="semester-slider-wrap">
                  <button type="button" className="semester-slider-arrow" onClick={() => scrollCourses(-1)}>‹</button>
                  <div className="semester-slider-track" ref={sliderRef}>
                    {courses.map((c) => {
                      const count = (enrollmentsByCourse.get(c.code) || []).length;
                      return (
                        <button
                          key={c.code}
                          type="button"
                          className={`semester-tab-card ${selectedCourseCode === c.code ? 'active' : ''}`}
                          onClick={() => setSelectedCourseCode(c.code)}
                        >
                          <div className="semester-tab-icon">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                            </svg>
                          </div>
                          <div>
                            <div className="semester-tab-title">{c.code}</div>
                            <div className="semester-tab-sub">{count} Students</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <button type="button" className="semester-slider-arrow" onClick={() => scrollCourses(1)}>›</button>
                </div>

                <div className="semester-section">
                  <div className="semester-section-header">
                    <div className="semester-section-title">
                      {selectedCourseCode} — {courses.find((c) => c.code === selectedCourseCode)?.title || ''}
                    </div>
                    <span className="semester-badge">{activeRoster.length} Enrolled</span>
                  </div>

                  {activeRoster.length === 0 ? (
                    <p style={{ color: 'var(--text-muted)' }}>No students enrolled in this course.</p>
                  ) : (
                    <table>
                      <thead>
                        <tr>
                          <th>Student ID</th>
                          <th>Student Name</th>
                          <th>7th Exam (/30)</th>
                          <th>12th Exam (/20)</th>
                          <th>Pre-Final (/10)</th>
                          <th>Final Exam (/40)</th>
                          <th>Final Grade</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeRoster.map((enr) => (
                          <tr key={enr.id}>
                            <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{enr.studentId}</td>
                            <td>{enr.studentName}</td>
                            <td>{enr.seventhWeekScore ?? '-'}</td>
                            <td>{enr.twelfthWeekScore ?? '-'}</td>
                            <td>{enr.prefinalScore ?? '-'}</td>
                            <td>{enr.finalExamScore ?? '-'}</td>
                            <td>
                              {enr.grade != null ? (
                                <span
                                  style={{
                                    ...gradeBadgeStyle(enr.letterGrade),
                                    padding: '0.2rem 0.65rem',
                                    borderRadius: '999px',
                                    fontWeight: '700',
                                    fontSize: '0.85rem'
                                  }}
                                >
                                  {enr.letterGrade} ({enr.grade})
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)', fontWeight: '600' }}>In Progress</span>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ padding: '0.35rem 0.85rem', fontSize: '0.84rem' }}
                                onClick={() => openEditMarks(enr)}
                              >
                                Edit Marks
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* 4. STUDENTS DIRECTORY */}
        {activeService === 'students' && <Students />}

        {/* 5. ADVISOR SCHEDULE TICKETS */}
        {activeService === 'tickets' && instructor.role === 'Advisor' && (
          <ScheduleTicketsPanel />
        )}
      </main>

      {/* Edit Marks Modal */}
      {editingEnrollment && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h3>Edit Marks — {editingEnrollment.studentName} ({editingEnrollment.courseCode})</h3>
            <form onSubmit={handleSaveMarks}>
              <div className="form-group">
                <label>7th Exam (/30)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="30"
                  className="form-control"
                  value={marksForm.seventhWeekScore}
                  onChange={(e) => setMarksForm((p) => ({ ...p, seventhWeekScore: e.target.value }))}
                />
              </div>
              <div className="form-group">
                <label>12th Exam (/20)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="20"
                  className="form-control"
                  value={marksForm.twelfthWeekScore}
                  onChange={(e) => setMarksForm((p) => ({ ...p, twelfthWeekScore: e.target.value }))}
                />
              </div>
              <div className="form-group">
                <label>Pre-Final (/10)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="10"
                  className="form-control"
                  value={marksForm.prefinalScore}
                  onChange={(e) => setMarksForm((p) => ({ ...p, prefinalScore: e.target.value }))}
                />
              </div>
              <div className="form-group">
                <label>Final Exam (/40)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="40"
                  className="form-control"
                  value={marksForm.finalExamScore}
                  onChange={(e) => setMarksForm((p) => ({ ...p, finalExamScore: e.target.value }))}
                />
              </div>
              <div style={{ background: 'var(--primary-light)', borderRadius: '10px', padding: '0.85rem 1rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Auto-Calculated Grade
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: '800', color: 'var(--primary)' }}>
                    {liveTotal != null ? `${liveTotal} / 100` : 'Enter marks above'}
                  </div>
                </div>
                {liveLetterGrade && (
                  <span
                    style={{
                      ...gradeBadgeStyle(liveLetterGrade),
                      padding: '0.3rem 0.85rem',
                      borderRadius: '999px',
                      fontWeight: '800',
                      fontSize: '1rem'
                    }}
                  >
                    {liveLetterGrade}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1.25rem' }}>
                <button type="submit" className="btn btn-primary" disabled={savingMarks}>
                  {savingMarks ? 'Saving...' : 'Save Marks'}
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ backgroundColor: '#e2e8f0', color: '#4a5568' }}
                  onClick={() => setEditingEnrollment(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default InstructorDashboard;
