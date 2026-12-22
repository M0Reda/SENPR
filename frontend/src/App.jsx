import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import PixieWidget from './components/PixieWidget';
import ToastContainer from './components/ToastContainer';

// Pages
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import Departments from './pages/Departments';
import Courses from './pages/Courses';
import Students from './pages/Students';
import Instructors from './pages/Instructors';
import InstructorDashboard from './pages/InstructorDashboard';
import StudentDashboard from './pages/StudentDashboard';
import AdminDashboard from './pages/AdminDashboard';
import AdvisorDashboard from './pages/AdvisorDashboard';
import Account from './pages/Account';

function AppLayout() {
  const location = useLocation();
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 240);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isFullWidthRoute =
    location.pathname.startsWith('/student-dashboard') ||
    location.pathname.startsWith('/professor-dashboard') ||
    location.pathname.startsWith('/instructor-dashboard') ||
    location.pathname.startsWith('/advisor-dashboard') ||
    location.pathname.startsWith('/admin-dashboard') ||
    location.pathname === '/login' ||
    location.pathname === '/register';

  return (
    <>
      <Navbar />
      <ToastContainer />
      <div className={isFullWidthRoute ? '' : 'container'}>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* Protected Routes */}
          <Route
            path="/departments/*"
            element={
              <ProtectedRoute allowedRoles={['Admin']}>
                <Departments />
              </ProtectedRoute>
            }
          />
          <Route
            path="/courses/*"
            element={
              <ProtectedRoute allowedRoles={['Admin', 'Instructor', 'Professor', 'Advisor', 'Student']}>
                <Courses />
              </ProtectedRoute>
            }
          />
          <Route
            path="/students/*"
            element={
              <ProtectedRoute allowedRoles={['Admin', 'Instructor', 'Professor', 'Advisor']}>
                <Students />
              </ProtectedRoute>
            }
          />
          <Route
            path="/professors/*"
            element={
              <ProtectedRoute allowedRoles={['Admin', 'Instructor', 'Professor', 'Advisor', 'Student']}>
                <Instructors />
              </ProtectedRoute>
            }
          />
          <Route
            path="/instructors/*"
            element={
              <ProtectedRoute allowedRoles={['Admin', 'Instructor', 'Professor', 'Advisor', 'Student']}>
                <Instructors />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin-dashboard/*"
            element={
              <ProtectedRoute allowedRoles={['Admin']}>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/advisor-dashboard/*"
            element={
              <ProtectedRoute allowedRoles={['Advisor']}>
                <AdvisorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/professor-dashboard/*"
            element={
              <ProtectedRoute allowedRoles={['Instructor', 'Professor']}>
                <InstructorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/instructor-dashboard/*"
            element={
              <ProtectedRoute allowedRoles={['Instructor', 'Professor']}>
                <InstructorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/student-dashboard/*"
            element={
              <ProtectedRoute allowedRoles={['Student']}>
                <StudentDashboard />
              </ProtectedRoute>
            }
          />

          <Route
            path="/account"
            element={
              <ProtectedRoute>
                <Account />
              </ProtectedRoute>
            }
          />

          {/* Catch all */}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </div>
      <PixieWidget />
      {showScrollTop && (
        <button
          type="button"
          className="scroll-top-btn"
          onClick={scrollToTop}
          aria-label="Back to top"
          title="Back to top"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19V5" />
            <path d="M5 12l7-7 7 7" />
          </svg>
        </button>
      )}
    </>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AppLayout />
    </BrowserRouter>
  );
}

export default App;
