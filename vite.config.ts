import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { teamApi } from './server/api';

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  // The server and its secrets stay out of the client bundle.

  const api: Plugin = {
    name: 'payroll-team',
    configureServer(server) {
      server.middlewares.use('/api/team', teamApi(env));
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/team', teamApi(env));
    },
  };
  return { plugins: [react(), api], server: { port: 5173, strictPort: true } };
});
