import { useState, useEffect } from 'react';
import api from '../services/api';
import authService from '../services/authService';

const Students = () => {
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const user = authService.getUser();
  const isAdmin = user && user.role === 'Admin';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [showPassword, setShowPassword] = useState(false);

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
  }, [searchQuery]);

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
      await authService.register({ ...registerData, role: 'Student' });
      closeAddModal();
      fetchData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to register student.');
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
      alert('Successfully enrolled!');
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to enroll student.');
    }
  };

  const q = searchQuery.toLowerCase();
  const filteredStudents = students.filter(s =>
    (s.fullName && s.fullName.toLowerCase().includes(q)) ||
    (s.universityId && s.universityId.toLowerCase().includes(q)) ||
    (s.email && s.email.toLowerCase().includes(q)) ||
    (s.standingStatus && s.standingStatus.toLowerCase().includes(q)) ||
    (s.advisorName && s.advisorName.toLowerCase().includes(q))
  );

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const pagedStudents = filteredStudents.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div>
      <div className="flex-between">
        <h2>Students Directory ({filteredStudents.length})</h2>
        {isAdmin && (
          <button className="btn btn-primary" onClick={openAddModal}>Register New Student</button>
        )}
      </div>

      <div className="search-container">
        <input
          type="text"
          className="search-input"
          placeholder="Search 1,000 students by name, ID, email, standing, or advisor..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {error && <div style={{ color: 'red', marginTop: '1rem' }}>{error}</div>}

      {loading ? (
        <p>Loading students...</p>
      ) : (
        <>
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
                    <td style={{ fontWeight: '600' }}>{student.universityId}</td>
                    <td>
                      <div>{student.fullName}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{student.email}</div>
                    </td>
                    <td>Sem {student.currentSemesterLevel} ({student.enrollmentPhase})</td>
                    <td>{student.totalCreditsCompleted} / 180</td>
                    <td style={{ fontWeight: '600' }}>{student.gpa != null ? student.gpa.toFixed(1) : 'New'}</td>
                    <td>{student.standingStatus}</td>
                    <td>{student.advisorName}</td>
                    {isAdmin && (
                      <td>
                        <button className="btn btn-primary" onClick={() => openEnrollModal(student)}>Enroll</button>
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
        </>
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
              <div className="form-group" style={{ position: 'relative' }}>
                <label>Password (Min 6 characters)</label>
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  className="form-control"
                  value={registerData.password}
                  onChange={handleRegisterChange}
                  required
                  style={{ paddingRight: '60px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '38px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: 'var(--primary)'
                  }}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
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
    </div>
  );
};

export default Students;
