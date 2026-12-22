import api, { refreshSession } from './api';
import { getAccessToken, getMustChangePassword, setSession, clearSession, setMustChangePassword } from './session';

const parseJwt = (token) => {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
    }).join(''));
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
};

const authService = {
  /** Restores the session after a page reload using the HttpOnly refresh cookie. */
  init: async () => {
    try {
      await refreshSession();
    } catch {
      clearSession();
    }
  },

  login: async (username, password) => {
    const response = await api.post('/auth/login', { username, password });
    setSession(response.data);
    return response.data;
  },

  /** Public sign-up: always creates a Student account. */
  register: async ({ username, password, fullName, major }) => {
    const response = await api.post('/auth/register', { username, password, fullName, major });
    return response.data;
  },

  logout: async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore – we clear the local session anyway
    }
    clearSession();
    window.location.href = '/login';
  },

  changePassword: async (currentPassword, newPassword) => {
    await api.post('/account/change-password', { currentPassword, newPassword });
    setMustChangePassword(false);
    // The server ended all sessions; sign in again with a fresh token.
  },

  isAuthenticated: () => !!getAccessToken(),

  mustChangePassword: () => getMustChangePassword(),

  getUser: () => {
    const token = getAccessToken();
    if (!token) return null;
    const decoded = parseJwt(token);
    if (!decoded) return null;
    const rawRole = decoded['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] || decoded.role;
    return {
      role: rawRole === 'Instructor' ? 'Professor' : rawRole,
      id: decoded['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'] || decoded.nameid || decoded.id || decoded.sub,
      username: decoded.sub || decoded.username,
      fullName: decoded.FullName || decoded.fullname || decoded.sub
    };
  }
};

export const getPortalHomePath = (role) => {
  if (role === 'Student') return '/student-dashboard';
  if (role === 'Admin') return '/admin-dashboard';
  if (role === 'Advisor') return '/advisor-dashboard';
  if (['Instructor', 'Professor'].includes(role)) return '/professor-dashboard';
  return '/';
};

export default authService;
