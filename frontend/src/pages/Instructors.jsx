import { useState, useEffect } from 'react';
import api from '../services/api';
import authService from '../services/authService';

const Instructors = () => {
  const [instructors, setInstructors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const user = authService.getUser();
  const isAdmin = user && user.role === 'Admin';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingInstructor, setEditingInstructor] = useState(null);
  const [showPassword, setShowPassword] = useState(false);

  const [registerData, setRegisterData] = useState({
    username: '',
    password: '',
    fullName: '',
    departmentId: ''
  });

  const [profileData, setProfileData] = useState({
    fullName: '',
    department: '',
    bio: '',
    officeLocation: '',
    phoneNumber: ''
  });

  const fetchInstructors = async () => {
    try {
      setLoading(true);
      const response = await api.get('/instructors');
      setInstructors(response.data);
      setError('');
    } catch (err) {
      setError('Failed to fetch instructors. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInstructors();
  }, []);

  const handleRegisterChange = (e) => {
    const { name, value } = e.target;
    setRegisterData(prev => ({ ...prev, [name]: value }));
  };

  const handleProfileChange = (e) => {
    const { name, value } = e.target;
    setProfileData(prev => ({ ...prev, [name]: value }));
  };

  const openAddModal = () => {
    setEditingInstructor(null);
    setRegisterData({ username: '', password: '', fullName: '', departmentId: '' });
    setIsModalOpen(true);
  };

  const openEditModal = (instructor) => {
    setEditingInstructor(instructor);
    setProfileData({
      fullName: instructor.fullName || '',
      department: instructor.department || '',
      bio: instructor.profile?.bio || '',
      officeLocation: instructor.profile?.officeLocation || '',
      phoneNumber: instructor.profile?.phoneNumber || ''
    });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingInstructor(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingInstructor) {
        await api.put(`/instructors/${editingInstructor.id}`, profileData);
      } else {
        await authService.register({
          ...registerData,
          role: 'Instructor'
        });
      }
      closeModal();
      fetchInstructors();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save instructor. Check constraints (e.g. password rules).');
    }
  };

  const q = searchQuery.toLowerCase();
  const filteredInstructors = instructors.filter(i =>
    (i.fullName && i.fullName.toLowerCase().includes(q)) ||
    (i.department && i.department.toLowerCase().includes(q)) ||
    (i.email && i.email.toLowerCase().includes(q))
  );

  return (
    <div>
      <div className="flex-between">
        <h2>Instructors Directory</h2>
        {isAdmin && (
          <button className="btn btn-primary" onClick={openAddModal}>Add New Instructor</button>
        )}
      </div>

      <div className="search-container">
        <input
          type="text"
          className="search-input"
          placeholder="Search instructors by name, email, or department..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {error && <div style={{ color: 'red', marginTop: '1rem' }}>{error}</div>}

      {loading ? (
        <p>Loading instructors...</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Department</th>
              <th>Office</th>
              <th>Bio</th>
              {isAdmin && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {filteredInstructors.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? "6" : "5"} style={{ textAlign: 'center' }}>No instructors found.</td>
              </tr>
            ) : (
              filteredInstructors.map(instructor => (
                <tr key={instructor.id}>
                  <td style={{ fontWeight: '600' }}>{instructor.fullName}</td>
                  <td>{instructor.email}</td>
                  <td>{instructor.department || 'N/A'}</td>
                  <td>{instructor.profile?.officeLocation || 'N/A'}</td>
                  <td>{instructor.profile?.bio || 'N/A'}</td>
                  {isAdmin && (
                    <td>
                      <button className="btn btn-primary" onClick={() => openEditModal(instructor)}>Edit Profile</button>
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
            <h3>{editingInstructor ? `Edit Profile: ${editingInstructor.fullName}` : 'Register New Instructor'}</h3>
            <form onSubmit={handleSubmit}>
              {!editingInstructor ? (
                <>
                  <div className="form-group">
                    <label>Email or Username</label>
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
                        color: 'var(--secondary)'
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
                    <label>Department (e.g. Computer Science)</label>
                    <input type="text" name="departmentId" className="form-control" value={registerData.departmentId} onChange={handleRegisterChange} required />
                  </div>
                </>
              ) : (
                <>
                  <div className="form-group">
                    <label>Full Name</label>
                    <input type="text" name="fullName" className="form-control" value={profileData.fullName} onChange={handleProfileChange} required />
                  </div>
                  <div className="form-group">
                    <label>Department</label>
                    <input type="text" name="department" className="form-control" value={profileData.department} onChange={handleProfileChange} required />
                  </div>
                  <div className="form-group">
                    <label>Office Location</label>
                    <input type="text" name="officeLocation" className="form-control" value={profileData.officeLocation} onChange={handleProfileChange} />
                  </div>
                  <div className="form-group">
                    <label>Phone Number</label>
                    <input type="text" name="phoneNumber" className="form-control" value={profileData.phoneNumber} onChange={handleProfileChange} />
                  </div>
                  <div className="form-group">
                    <label>Bio</label>
                    <input type="text" name="bio" className="form-control" value={profileData.bio} onChange={handleProfileChange} />
                  </div>
                </>
              )}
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

export default Instructors;
