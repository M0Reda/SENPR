import { useState, useEffect, useMemo, useRef } from 'react';
import api from '../services/api';
import authService from '../services/authService';

const TERM_TABS = [
  { key: 'ALL', label: 'All Terms' },
  { key: '1', label: 'Year 1 · Fall (Sem 1)' },
  { key: '2', label: 'Year 1 · Spring (Sem 2)' },
  { key: '3', label: 'Year 2 · Fall (Sem 3)' },
  { key: '4', label: 'Year 2 · Spring (Sem 4)' },
  { key: '5', label: 'Year 3 · Fall (Sem 5)' },
  { key: '6', label: 'Year 3 · Spring (Sem 6)' },
  { key: '7', label: 'Year 4 · Fall (Sem 7)' },
  { key: '8', label: 'Year 4 · Spring (Sem 8)' },
  { key: '9', label: 'Year 5 · Fall (Sem 9)' },
  { key: '10', label: 'Year 5 · Spring (Sem 10)' },
  { key: 'Elective', label: 'Electives' }
];

const Courses = () => {
  const [courses, setCourses] = useState([]);
  const [instructors, setInstructors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('ALL');
  const [sortBy, setSortBy] = useState('code_asc');
  const sliderRef = useRef(null);

  const user = authService.getUser();
  const isAdmin = user && user.role === 'Admin';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    code: '',
    title: '',
    description: '',
    creditHours: 3,
    courseType: 'Required',
    recommendedTerm: '1',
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
      setInstructors(response.data.filter((i) => i.role === 'Professor' || i.role === 'Instructor'));
    } catch (err) {
      console.error('Failed to fetch professors');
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
      courseType: 'Required',
      recommendedTerm: selectedTerm === 'ALL' ? '1' : selectedTerm,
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
      courseType: course.courseType || 'Required',
      recommendedTerm: course.recommendedTerm || '1',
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

  const scrollTerms = (dir) => {
    if (!sliderRef.current) return;
    sliderRef.current.scrollBy({ left: dir * 340, behavior: 'smooth' });
  };

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return courses
      .filter((c) => {
        if (selectedTerm !== 'ALL' && (c.recommendedTerm || 'Elective') !== selectedTerm) return false;
        if (
          q &&
          !(c.title && c.title.toLowerCase().includes(q)) &&
          !(c.code && c.code.toLowerCase().includes(q)) &&
          !(c.instructorName && c.instructorName.toLowerCase().includes(q))
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'code_desc': return (b.code || '').localeCompare(a.code || '');
          case 'title_asc': return (a.title || '').localeCompare(b.title || '');
          case 'title_desc': return (b.title || '').localeCompare(a.title || '');
          case 'credits_desc': return (b.creditHours || 0) - (a.creditHours || 0);
          case 'credits_asc': return (a.creditHours || 0) - (b.creditHours || 0);
          case 'prof_asc': return (a.instructorName || '').localeCompare(b.instructorName || '');
          default: return (a.code || '').localeCompare(b.code || '');
        }
      });
  }, [courses, searchQuery, selectedTerm, sortBy]);

  return (
    <div>
      <div className="flex-between" style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ color: 'var(--primary)', fontSize: '1.85rem' }}>
          Courses Management ({filteredCourses.length})
        </h2>
        {isAdmin && (
          <button className="btn btn-primary" onClick={openAddModal}>Add New Course</button>
        )}
      </div>

      {/* Terms of the Year Horizontal Slide Bar */}
      <div className="semester-slider-wrap">
        <button type="button" className="semester-slider-arrow" onClick={() => scrollTerms(-1)}>‹</button>
        <div className="semester-slider-track" ref={sliderRef}>
          {TERM_TABS.map((tab) => {
            const count =
              tab.key === 'ALL'
                ? courses.length
                : courses.filter((c) => (c.recommendedTerm || 'Elective') === tab.key).length;
            return (
              <button
                key={tab.key}
                type="button"
                className={`semester-tab-card ${selectedTerm === tab.key ? 'active' : ''}`}
                onClick={() => setSelectedTerm(tab.key)}
              >
                <div className="semester-tab-icon">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <path d="M16 2v4M8 2v4M3 10h18" />
                  </svg>
                </div>
                <div>
                  <div className="semester-tab-title">{tab.label}</div>
                  <div className="semester-tab-sub">{count} Courses</div>
                </div>
              </button>
            );
          })}
        </div>
        <button type="button" className="semester-slider-arrow" onClick={() => scrollTerms(1)}>›</button>
      </div>

      {/* Search & Arrange Toolbar */}
      <div className="toolbar-bar">
        <input
          type="text"
          className="search-input"
          style={{ maxWidth: '280px' }}
          placeholder="Search courses by title, code, or professor..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <select className="toolbar-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="code_asc">Arrange by: Course Code (A–Z)</option>
          <option value="code_desc">Arrange by: Course Code (Z–A)</option>
          <option value="title_asc">Arrange by: Title (A–Z)</option>
          <option value="title_desc">Arrange by: Title (Z–A)</option>
          <option value="credits_desc">Arrange by: Credits (High → Low)</option>
          <option value="credits_asc">Arrange by: Credits (Low → High)</option>
          <option value="prof_asc">Arrange by: Professor (A–Z)</option>
        </select>
      </div>

      {error && <div style={{ color: 'red', marginBottom: '1rem' }}>{error}</div>}

      {loading ? (
        <p>Loading courses...</p>
      ) : (
        <div className="semester-section">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Title</th>
                <th>Term</th>
                <th>Type</th>
                <th>Credits</th>
                <th>Professor</th>
                {isAdmin && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {filteredCourses.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? "7" : "6"} style={{ textAlign: 'center' }}>No courses found.</td>
                </tr>
              ) : (
                filteredCourses.map(course => (
                  <tr key={course.id}>
                    <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{course.code}</td>
                    <td>{course.title}</td>
                    <td>{isNaN(parseInt(course.recommendedTerm, 10)) ? course.recommendedTerm : `Sem ${course.recommendedTerm}`}</td>
                    <td>{course.courseType}</td>
                    <td>{course.creditHours}</td>
                    <td>{course.instructorName || 'TBA'}</td>
                    {isAdmin && (
                      <td>
                        <button className="btn btn-primary" style={{ marginRight: '0.5rem', padding: '0.35rem 0.75rem', fontSize: '0.84rem' }} onClick={() => openEditModal(course)}>Edit</button>
                        <button className="btn btn-danger" style={{ padding: '0.35rem 0.75rem', fontSize: '0.84rem' }} onClick={() => handleDelete(course.id)}>Delete</button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {isModalOpen && isAdmin && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h3>{editingId ? 'Edit Course' : 'Add New Course'}</h3>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Course Code (e.g. CC111)</label>
                <input type="text" name="code" className="form-control" value={formData.code} onChange={handleChange} disabled={!!editingId} required />
              </div>
              <div className="form-group">
                <label>Title</label>
                <input type="text" name="title" className="form-control" value={formData.title} onChange={handleChange} required />
              </div>
              <div className="form-group">
                <label>Recommended Term</label>
                <select name="recommendedTerm" className="form-control" value={formData.recommendedTerm} onChange={handleChange}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={String(n)}>Semester {n}</option>
                  ))}
                  <option value="Elective">Elective</option>
                </select>
              </div>
              <div className="form-group">
                <label>Course Type</label>
                <select name="courseType" className="form-control" value={formData.courseType} onChange={handleChange}>
                  <option value="Required">Required</option>
                  <option value="Elective">Elective</option>
                </select>
              </div>
              <div className="form-group">
                <label>Credit Hours (0-6)</label>
                <input type="number" name="creditHours" className="form-control" value={formData.creditHours} onChange={handleChange} min="0" max="6" required />
              </div>
              <div className="form-group">
                <label>Professor</label>
                <select name="instructorId" className="form-control" value={formData.instructorId} onChange={handleChange}>
                  <option value="">-- Select Professor --</option>
                  {instructors.map(inst => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName} ({inst.id})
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
