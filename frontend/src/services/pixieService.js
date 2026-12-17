import axios from 'axios';
import Cookies from 'js-cookie';

// Same-origin path proxied by nginx (docker) or the Vite dev proxy (npm run dev).
const PIXIE_URL = import.meta.env.VITE_PIXIE_URL || '/pixie';

const client = axios.create({ baseURL: PIXIE_URL, timeout: 300000 });

client.interceptors.request.use((config) => {
  const token = Cookies.get('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

const explain = (err) => {
  if (err.response?.data?.detail) return err.response.data.detail;
  if (err.code === 'ECONNABORTED') return 'Pixie took too long to answer. Please try again.';
  return 'Pixie is not reachable right now. Please try again in a moment.';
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
