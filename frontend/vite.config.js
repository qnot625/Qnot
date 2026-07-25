import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          about: path.resolve(__dirname, 'about.html'), // <--- ADDED
          admin: path.resolve(__dirname, 'admin.html'),
          appointments: path.resolve(__dirname, 'appointments.html'),
          business: path.resolve(__dirname, 'business.html'),
          dashboard: path.resolve(__dirname, 'dashboard.html'),
          events: path.resolve(__dirname, 'events.html'),
          login: path.resolve(__dirname, 'login.html'),
          notifications: path.resolve(__dirname, 'notifications.html'),
          profile: path.resolve(__dirname, 'profile.html'),
          queue: path.resolve(__dirname, 'queue.html'),
          signup: path.resolve(__dirname, 'signup.html'),
          team: path.resolve(__dirname, 'team.html'), // <--- ADDED (also present in your repo)
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});