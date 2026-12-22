import { Navigate, useLocation } from 'react-router-dom';
import authService from '../services/authService';

const ProtectedRoute = ({ children, allowedRoles }) => {
  const location = useLocation();

  if (!authService.isAuthenticated()) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  // Accounts with a temporary password must set their own before using the portal.
  if (authService.mustChangePassword() && location.pathname !== '/account') {
    return <Navigate to="/account?force=1" replace />;
  }

  if (allowedRoles && allowedRoles.length > 0) {
    const user = authService.getUser();
    if (!user || !allowedRoles.includes(user.role)) {
      return <Navigate to="/" replace />;
    }
  }

  return children;
};

export default ProtectedRoute;
