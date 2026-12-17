import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: '0.0.0.0',
    // `npm run dev`: forward Pixie calls to local EduBot API (same as nginx in docker)
    proxy: {
      '/pixie': {
        target: process.env.PIXIE_TARGET || 'http://127.0.0.1:7860',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/pixie/, ''),
        timeout: 300000,
        proxyTimeout: 300000,
      },
    },
  },
})
