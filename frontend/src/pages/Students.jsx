import { useState, useEffect, useMemo } from 'react';
import api from '../services/api';
import authService from '../services/authService';
import TempPasswordModal from '../components/TempPasswordModal';
import { getErrorMessage } from '../services/api';
import { toast } from '../services/toast';

const Students = () => {
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('name_asc');
  const [standingFilter, setStandingFilter] = useState('all');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const user = authService.getUser();
  const isAdmin = user && user.role === 'Admin';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [tempPw, setTempPw] = useState(null);

  const [registerData, setRegisterData] = useState({
    username: '',
    password: '',
    fullName: '',
    major: 'Computer Engineering'
  });

  const [enrollData, setEnrollData] = useState({
    courseId: ''
  });

  const fetchData = async () => {
    try {
      setLoading(true);
      const [studentsRes, coursesRes] = await Promise.all([
        api.get('/students'),
        api.get('/courses')
      ]);
      setStudents(studentsRes.data);
      setCourses(coursesRes.data);
      setError('');
    } catch (err) {
      setError('Failed to fetch students. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, sortBy, standingFilter, semesterFilter]);

  const handleRegisterChange = (e) => {
    const { name, value } = e.target;
    setRegisterData(prev => ({ ...prev, [name]: value }));
  };

  const openAddModal = () => {
    setRegisterData({ username: '', password: '', fullName: '', major: 'Computer Engineering' });
    setIsModalOpen(true);
  };

  const closeAddModal = () => setIsModalOpen(false);

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    try {
      // Admin-only endpoint: the server generates a temporary password the student must change.
      const res = await api.post('/admin/users', {
        userId: registerData.username.trim(),
        fullName: registerData.fullName,
        role: 'Student',
        major: registerData.major || null,
      });
      closeAddModal();
      setTempPw({ userId: res.data.user.id, password: res.data.temporaryPassword });
      toast.success(`Student ${res.data.user.id} registered.`);
      fetchData();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to register student.'));
    }
  };

  const openEnrollModal = (student) => {
    setSelectedStudent(student);
    setEnrollData({ courseId: '' });
    setIsEnrollModalOpen(true);
  };

  const closeEnrollModal = () => {
    setIsEnrollModalOpen(false);
    setSelectedStudent(null);
  };

  const handleEnrollSubmit = async (e) => {
    e.preventDefault();
    if (!enrollData.courseId || !selectedStudent) return;

    try {
      await api.post('/enrollments', {
        studentId: selectedStudent.id,
        courseId: enrollData.courseId
      });
      closeEnrollModal();
      toast.success('Successfully enrolled!');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to enroll student.'));
    }
  };

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students
      .filter((s) => {
        if (standingFilter !== 'all' && !(s.standingStatus || '').toLowerCase().includes(standingFilter.toLowerCase())) return false;
        if (semesterFilter !== 'all' && String(s.currentSemesterLevel) !== semesterFilter) return false;
        if (
          q &&
          !(s.fullName && s.fullName.toLowerCase().includes(q)) &&
          !(s.universityId && s.universityId.toLowerCase().includes(q)) &&
          !(s.email && s.email.toLowerCase().includes(q)) &&
          !(s.standingStatus && s.standingStatus.toLowerCase().includes(q)) &&
          !(s.advisorName && s.advisorName.toLowerCase().includes(q))
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'name_desc': return (b.fullName || '').localeCompare(a.fullName || '');
          case 'id_asc': return (a.universityId || '').localeCompare(b.universityId || '');
          case 'id_desc': return (b.universityId || '').localeCompare(a.universityId || '');
          case 'gpa_desc': return (b.gpa ?? -1) - (a.gpa ?? -1);
          case 'gpa_asc': return (a.gpa ?? 99) - (b.gpa ?? 99);
          case 'sem_desc': return (b.currentSemesterLevel || 0) - (a.currentSemesterLevel || 0);
          case 'sem_asc': return (a.currentSemesterLevel || 0) - (b.currentSemesterLevel || 0);
          case 'advisor_asc': return (a.advisorName || '').localeCompare(b.advisorName || '');
          default: return (a.fullName || '').localeCompare(b.fullName || '');
        }
      });
  }, [students, searchQuery, sortBy, standingFilter, semesterFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const pagedStudents = filteredStudents.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div>
      <div className="flex-between" style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ color: 'var(--primary)', fontSize: '1.85rem' }}>
          Students Directory ({filteredStudents.length})
        </h2>
        {isAdmin && (
          <button className="btn btn-primary" onClick={openAddModal}>Register New Student</button>
        )}
      </div>

      <div className="toolbar-bar">
        <input
          type="text"
          className="search-input"
          style={{ maxWidth: '280px' }}
          placeholder="Search name, ID, email, or advisor..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <select className="toolbar-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="name_asc">Arrange by: Name (A–Z)</option>
          <option value="name_desc">Arrange by: Name (Z–A)</option>
          <option value="id_asc">Arrange by: Student ID (Asc)</option>
          <option value="id_desc">Arrange by: Student ID (Desc)</option>
          <option value="gpa_desc">Arrange by: GPA (High → Low)</option>
          <option value="gpa_asc">Arrange by: GPA (Low → High)</option>
          <option value="sem_desc">Arrange by: Semester (High → Low)</option>
          <option value="sem_asc">Arrange by: Semester (Low → High)</option>
          <option value="advisor_asc">Arrange by: Advisor (A–Z)</option>
        </select>

        <select className="toolbar-select" value={semesterFilter} onChange={(e) => setSemesterFilter(e.target.value)}>
          <option value="all">Semester: All</option>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <option key={n} value={String(n)}>Semester {n}</option>
          ))}
        </select>

        <select className="toolbar-select" value={standingFilter} onChange={(e) => setStandingFilter(e.target.value)}>
          <option value="all">Standing: All</option>
          <option value="Excellent">Excellent</option>
          <option value="Very Good">Very Good</option>
          <option value="Good">Good</option>
          <option value="Pass">Pass</option>
          <option value="Probation">Academic Probation</option>
        </select>
      </div>

      {error && <div style={{ color: 'red', marginBottom: '1rem' }}>{error}</div>}

      {loading ? (
        <p>Loading students...</p>
      ) : (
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
                <th>Advisor</th>
                {isAdmin && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {pagedStudents.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? "8" : "7"} style={{ textAlign: 'center' }}>No students found.</td>
                </tr>
              ) : (
                pagedStudents.map(student => (
                  <tr key={student.id}>
                    <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{student.universityId}</td>
                    <td>
                      <div style={{ fontWeight: '600' }}>{student.fullName}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{student.email}</div>
                    </td>
                    <td>Sem {student.currentSemesterLevel} ({student.enrollmentPhase})</td>
                    <td>{student.totalCreditsCompleted} / 180</td>
                    <td style={{ fontWeight: '700', color: student.gpa != null && student.gpa < 2.0 ? '#c53030' : 'var(--primary)' }}>
                      {student.gpa != null ? student.gpa.toFixed(1) : 'New'}
                    </td>
                    <td>{student.standingStatus}</td>
                    <td>{student.advisorName}</td>
                    {isAdmin && (
                      <td>
                        <button className="btn btn-primary" style={{ padding: '0.35rem 0.85rem', fontSize: '0.84rem' }} onClick={() => openEnrollModal(student)}>Enroll</button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>
              Page {page} of {totalPages} ({filteredStudents.length} students)
            </span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button className="btn" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Previous</button>
              <button className="btn" disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>Next</button>
            </div>
          </div>
        </div>
      )}

      {isModalOpen && isAdmin && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h3>Register New Student</h3>
            <form onSubmit={handleRegisterSubmit}>
              <div className="form-group">
                <label>Student ID</label>
                <input type="text" name="username" className="form-control" value={registerData.username} onChange={handleRegisterChange} required />
              </div>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', margin: '0 0 1rem' }}>A temporary password will be generated. The student must change it at first sign-in.</p>
              <div className="form-group">
                <label>Full Name</label>
                <input type="text" name="fullName" className="form-control" value={registerData.fullName} onChange={handleRegisterChange} required />
              </div>
              <div className="form-group">
                <label>Major</label>
                <input type="text" name="major" className="form-control" value={registerData.major} onChange={handleRegisterChange} required />
              </div>
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1.5rem' }}>
                <button type="submit" className="btn btn-primary">Save Student</button>
                <button type="button" className="btn" onClick={closeAddModal} style={{ backgroundColor: '#e2e8f0', color: '#4a5568' }}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isEnrollModalOpen && selectedStudent && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h3>Enroll {selectedStudent.fullName} ({selectedStudent.universityId})</h3>
            <form onSubmit={handleEnrollSubmit}>
              <div className="form-group">
                <label>Select Course</label>
                <select
                  name="courseId"
                  className="form-control"
                  value={enrollData.courseId}
                  onChange={(e) => setEnrollData({ courseId: e.target.value })}
                  required
                >
                  <option value="">-- Choose a course --</option>
                  {courses.map(course => (
                    <option key={course.id} value={course.id}>
                      {course.code} - {course.title} ({course.creditHours} cr)
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1.5rem' }}>
                <button type="submit" className="btn btn-primary">Enroll</button>
                <button type="button" className="btn" onClick={closeEnrollModal} style={{ backgroundColor: '#e2e8f0', color: '#4a5568' }}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
      <TempPasswordModal userId={tempPw?.userId} password={tempPw?.password} title="Student registered" onClose={() => setTempPw(null)} />
    </div>
  );
};

export default Students;
