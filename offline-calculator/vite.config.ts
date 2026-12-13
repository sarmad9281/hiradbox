import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * برنامه کاملاً آفلاین: هیچ پروکسی، هیچ متغیر محیطی بیرونی و هیچ منبع CDN.
 * همه فایل‌ها (فونت، آیکون SVG، اسکریپت، استایل) داخل خروجی بسته‌بندی می‌شوند.
 */
export default defineConfig({
  plugins: [react()],
  // مسیرهای نسبی: بسته خروجی هم در Tauri و هم اگر مستقیم از فایل باز شود کار می‌کند
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    // همه چیز در یک بسته تا بارگذاری از فایل/وب‌ویو Tauri بدون درخواست شبکه انجام شود
    assetsInlineLimit: 0,
  },
  server: {
    host: '0.0.0.0',
    port: 4181,
  },
  preview: {
    host: '0.0.0.0',
    port: 4180,
  },
});
