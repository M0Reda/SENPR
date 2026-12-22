import axios from 'axios';
import { getAccessToken, clearSession } from './session';
import { refreshSession } from './api';

// Same-origin path proxied by nginx (docker) or the Vite dev proxy (npm run dev).
const PIXIE_URL = import.meta.env.VITE_PIXIE_URL || '/pixie';

const client = axios.create({ baseURL: PIXIE_URL, timeout: 300000 });

client.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { response, config } = error;
    if (response?.status === 401 && config && !config._retried) {
      config._retried = true;
      try {
        await refreshSession();
        return client(config);
      } catch {
        clearSession();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login?expired=1';
        }
      }
    }
    return Promise.reject(error);
  }
);

const formatDetail = (detail) => {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => (typeof d === 'string' ? d : d?.msg || JSON.stringify(d))).join('; ');
  }
  if (detail && typeof detail === 'object') return detail.msg || JSON.stringify(detail);
  return '';
};

const explain = (err) => {
  const msg = formatDetail(err.response?.data?.detail) || err.response?.data?.message;
  if (msg) return msg;
  if (err.code === 'ECONNABORTED') return 'Pixie took too long to answer. Please try again.';
  return 'Pixie is still starting up or unreachable right now. Please try again in a moment.';
};

const pixieService = {
  ask: async (message) => {
    try {
      const { data } = await client.post('/api/chat', { message });
      return data.reply;
    } catch (err) {
      throw new Error(explain(err));
    }
  },
  clear: () => client.post('/api/chat/clear').catch(() => {}),
};

export default pixieService;
