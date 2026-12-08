import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { join } from 'node:path';

/**
 * تنظیمات Vite برای Frontend (SPA).
 * API در Cloudflare Worker اجرا می‌شود و Frontend فقط با مسیر نسبی /api با آن صحبت می‌کند.
 * در حالت توسعه از سرور کمکی `npm run dev` استفاده می‌شود که /api را به Worker محلی پروکسی می‌کند.
 */
export default defineConfig({
  plugins: [react()],
  root: 'src/client',
  publicDir: join(process.cwd(), 'public'),
  build: {
    outDir: join(process.cwd(), 'dist/client'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8788',
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
  },
});
