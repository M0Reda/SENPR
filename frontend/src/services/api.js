import axios from 'axios';
import { getAccessToken, setSession, clearSession } from './session';
import { toast } from './toast';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  'http://localhost:5249/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // sends the HttpOnly refresh cookie to /api/auth/*
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach the in-memory access token.
api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
  }
  return config;
});

// One shared refresh request, so many 401s at once only trigger a single refresh.
let refreshPromise = null;
export const refreshSession = () => {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true })
      .then((res) => {
        setSession(res.data);
        return res.data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

const isAuthCall = (url = '') => url.includes('/auth/');

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { response, config } = error;

    if (!response) {
      toast.error('Cannot reach the server. Check that the API is running.');
      return Promise.reject(error);
    }

    // Access token expired: silently get a new one and retry once.
    if (response.status === 401 && !config._retried && !isAuthCall(config.url)) {
      config._retried = true;
      try {
        await refreshSession();
        return api(config);
      } catch {
        clearSession();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login?expired=1';
        }
      }
    }

    if (response.status === 429) {
      toast.error(response.data?.message || 'Too many requests. Please wait a minute.');
    } else if (response.status >= 500) {
      toast.error('Something went wrong on the server. Please try again.');
    }

    return Promise.reject(error);
  }
);

/** Turns any API error (our {message} shape or ASP.NET validation errors) into one readable sentence. */
export const getErrorMessage = (err, fallback = 'Something went wrong. Please try again.') => {
  const data = err?.response?.data;
  if (!data) return fallback;
  if (typeof data === 'string') return data;
  if (data.message) return data.message;
  if (data.errors) {
    const first = Object.values(data.errors).flat()[0];
    if (first) return first;
  }
  return data.title || fallback;
};

export default api;
