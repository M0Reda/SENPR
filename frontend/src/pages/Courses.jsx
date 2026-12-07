import { useState, useEffect } from 'react';
import api from '../services/api';
import authService from '../services/authService';

const Courses = () => {
  const [courses, setCourses] = useState([]);
  const [instructors, setInstructors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const user = authService.getUser();
  const isAdmin = user && user.role === 'Admin';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    code: '',
    title: '',
    description: '',
    creditHours: 3,
    instructorId: ''
  });

  const fetchCourses = async () => {
    try {
      setLoading(true);
      const response = await api.get('/courses');
      setCourses(response.data);
      setError('');
    } catch (err) {
      setError('Failed to fetch courses. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const fetchInstructors = async () => {
    if (!isAdmin) return;
    try {
      const response = await api.get('/instructors');
      setInstructors(response.data);
    } catch (err) {
      console.error('Failed to fetch instructors');
    }
  };

  useEffect(() => {
    fetchCourses();
    fetchInstructors();
  }, []);

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'number' ? Number(value) : value
    }));
  };

  const openAddModal = () => {
    setEditingId(null);
    setFormData({
      code: '',
      title: '',
      description: '',
      creditHours: 3,
      instructorId: instructors[0]?.id || ''
    });
    setIsModalOpen(true);
  };

  const openEditModal = (course) => {
    setEditingId(course.id);
    setFormData({
      code: course.code || '',
      title: course.title || '',
      description: course.description || '',
      creditHours: course.creditHours || 3,
      instructorId: course.instructorId || ''
    });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingId(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await api.put(`/courses/${editingId}`, formData);
      } else {
        await api.post('/courses', formData);
      }
      closeModal();
      fetchCourses();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save course. Ensure course code is unique and fields are valid.');
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm('Are you sure you want to delete this course?')) {
      try {
        await api.delete(`/courses/${id}`);
        fetchCourses();
      } catch (err) {
        alert(err.response?.data?.message || 'Failed to delete course.');
      }
    }
  };

  const q = searchQuery.toLowerCase();
  const filteredCourses = courses.filter(c =>
    (c.title && c.title.toLowerCase().includes(q)) ||
    (c.code && c.code.toLowerCase().includes(q)) ||
    (c.instructorName && c.instructorName.toLowerCase().includes(q))
  );

  return (
    <div>
      <div className="flex-between">
        <h2>Courses Management</h2>
        {isAdmin && (
          <button className="btn btn-primary" onClick={openAddModal}>Add New Course</button>
        )}
      </div>

      <div className="search-container">
        <input
          type="text"
          className="search-input"
          placeholder="Search courses by title, code, or instructor..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {error && <div style={{ color: 'red', marginTop: '1rem' }}>{error}</div>}

      {loading ? (
        <p>Loading courses...</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Title</th>
              <th>Description</th>
              <th>Credits</th>
              <th>Instructor</th>
              {isAdmin && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {filteredCourses.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? "6" : "5"} style={{ textAlign: 'center' }}>No courses found.</td>
              </tr>
            ) : (
              filteredCourses.map(course => (
                <tr key={course.id}>
                  <td style={{ fontWeight: '600' }}>{course.code}</td>
                  <td>{course.title}</td>
                  <td>{course.description || 'N/A'}</td>
                  <td>{course.creditHours}</td>
                  <td>{course.instructorName || 'N/A'}</td>
                  {isAdmin && (
                    <td>
                      <button className="btn btn-primary" style={{ marginRight: '0.5rem' }} onClick={() => openEditModal(course)}>Edit</button>
                      <button className="btn btn-danger" onClick={() => handleDelete(course.id)}>Delete</button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}

      {isModalOpen && isAdmin && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h3>{editingId ? 'Edit Course' : 'Add New Course'}</h3>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Course Code (e.g. CS-101)</label>
                <input type="text" name="code" className="form-control" value={formData.code} onChange={handleChange} required />
              </div>
              <div className="form-group">
                <label>Title</label>
                <input type="text" name="title" className="form-control" value={formData.title} onChange={handleChange} required />
              </div>
              <div className="form-group">
                <label>Description</label>
                <input type="text" name="description" className="form-control" value={formData.description} onChange={handleChange} />
              </div>
              <div className="form-group">
                <label>Credit Hours (1-12)</label>
                <input type="number" name="creditHours" className="form-control" value={formData.creditHours} onChange={handleChange} min="1" max="12" required />
              </div>
              <div className="form-group">
                <label>Instructor</label>
                <select name="instructorId" className="form-control" value={formData.instructorId} onChange={handleChange} required>
                  <option value="">-- Select Instructor --</option>
                  {instructors.map(inst => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName} ({inst.department})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1.5rem' }}>
                <button type="submit" className="btn btn-primary">Save</button>
                <button type="button" className="btn" onClick={closeModal} style={{ backgroundColor: '#e2e8f0', color: '#4a5568' }}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Courses;
