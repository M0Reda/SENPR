import { useState, useEffect } from 'react';
import api from '../services/api';
import authService from '../services/authService';
import TempPasswordModal from '../components/TempPasswordModal';
import { getErrorMessage } from '../services/api';
import { toast } from '../services/toast';

const Instructors = () => {
  const [instructors, setInstructors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name_asc');

  const user = authService.getUser();
  const isAdmin = user && user.role === 'Admin';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingInstructor, setEditingInstructor] = useState(null);
  const [tempPw, setTempPw] = useState(null);

  const [registerData, setRegisterData] = useState({
    username: '',
    role: 'Professor',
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
      setError('Failed to fetch faculty & advisors. Please try again.');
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
    setRegisterData({ username: '', role: 'Professor', fullName: '', departmentId: '' });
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
        // Admin-only endpoint: the server generates a temporary password the user must change.
        const res = await api.post('/admin/users', {
          userId: registerData.username.trim(),
          fullName: registerData.fullName,
          role: registerData.role,
          department: registerData.departmentId || null,
        });
        setTempPw({ userId: res.data.user.id, password: res.data.temporaryPassword });
      }
      closeModal();
      toast.success(editingInstructor ? 'Profile saved.' : 'Staff account created.');
      fetchInstructors();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to save.'));
    }
  };

  const q = searchQuery.toLowerCase();
  const normalizeStaffRole = (r) => (r === 'Instructor' ? 'Professor' : r);
  const filteredInstructors = instructors
    .map((i) => ({ ...i, role: normalizeStaffRole(i.role) }))
    .filter(i => {
      if (roleFilter !== 'all' && i.role !== roleFilter) return false;
      return (
        (i.fullName && i.fullName.toLowerCase().includes(q)) ||
        (i.department && i.department.toLowerCase().includes(q)) ||
        (i.email && i.email.toLowerCase().includes(q)) ||
        (i.id && i.id.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (sortBy === 'name_desc') return (b.fullName || '').localeCompare(a.fullName || '');
      if (sortBy === 'role') return (a.role || '').localeCompare(b.role || '') || (a.fullName || '').localeCompare(b.fullName || '');
      if (sortBy === 'id_asc') return (a.id || '').localeCompare(b.id || '');
      return (a.fullName || '').localeCompare(b.fullName || '');
    });

  return (
    <div>
      <div className="flex-between" style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ color: 'var(--primary)', fontSize: '1.85rem' }}>
          Faculty & Advisors ({filteredInstructors.length})
        </h2>
        {isAdmin && (
          <button className="btn btn-primary" onClick={openAddModal}>Add New Faculty</button>
        )}
      </div>

      <div className="toolbar-bar">
        <input
          type="text"
          className="search-input"
          style={{ maxWidth: '280px' }}
          placeholder="Search by name, ID, email, or department..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <select className="toolbar-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="all">Role: All ({instructors.length})</option>
          <option value="Professor">Professors</option>
          <option value="Advisor">Advisors</option>
        </select>

        <select className="toolbar-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="name_asc">Arrange by: Name (A–Z)</option>
          <option value="name_desc">Arrange by: Name (Z–A)</option>
          <option value="role">Arrange by: Role</option>
          <option value="id_asc">Arrange by: Employee ID</option>
        </select>
      </div>

      {error && <div style={{ color: 'red', marginTop: '1rem' }}>{error}</div>}

      {loading ? (
        <p>Loading faculty &amp; advisors...</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Email</th>
              <th>Department</th>
              <th>Office</th>
              {isAdmin && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {filteredInstructors.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? "6" : "5"} style={{ textAlign: 'center' }}>No faculty or advisors found.</td>
              </tr>
            ) : (
              filteredInstructors.map(instructor => (
                <tr key={instructor.id}>
                  <td style={{ fontWeight: '600' }}>{instructor.fullName}</td>
                  <td><span className={`role-pill role-${(instructor.role || '').toLowerCase()}`}>{instructor.role}</span></td>
                  <td>{instructor.email}</td>
                  <td>{instructor.department || 'N/A'}</td>
                  <td>{instructor.profile?.officeLocation || 'N/A'}</td>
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
            <h3>{editingInstructor ? `Edit Profile: ${editingInstructor.fullName}` : 'Add New Faculty / Advisor'}</h3>
            <form onSubmit={handleSubmit}>
              {!editingInstructor ? (
                <>
                  <div className="form-group">
                    <label>Staff ID</label>
                    <input type="text" name="username" className="form-control" value={registerData.username} onChange={handleRegisterChange} required />
                  </div>
                  <div className="form-group">
                    <label>Role</label>
                    <select name="role" className="form-control" value={registerData.role} onChange={handleRegisterChange}>
                      <option value="Professor">Professor</option>
                      <option value="Advisor">Advisor</option>
                    </select>
                    <small style={{ color: 'var(--text-muted)' }}>A temporary password will be generated; they must change it at first sign-in.</small>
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
      <TempPasswordModal userId={tempPw?.userId} password={tempPw?.password} title="Staff account created" onClose={() => setTempPw(null)} />
    </div>
  );
};

export default Instructors;
