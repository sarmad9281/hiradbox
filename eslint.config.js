import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default tseslint.config(
  {
    // پوشه‌های تولیدی و اسکریپت‌های موقت توسعه (خارج از کنترل نسخه) بررسی نمی‌شوند
    ignores: [
      'dist',
      'node_modules',
      '.wrangler',
      'coverage',
      'tmp',
      '.dev.vars',
      // پروژه آفلاین جداگانه است (Tauri + Vite) و خروجی ساخت خودش را دارد
      'offline-calculator/dist',
      'offline-calculator/node_modules',
      'offline-calculator/src-tauri/target',
      'offline-calculator/src-tauri/gen',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.worker, ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    files: ['public/sw.js'],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.serviceworker } },
  },
  {
    files: ['scripts/**/*.mjs', 'offline-calculator/scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.node } },
  },
  {
    files: ['tests/**/*.ts'],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.node } },
  },
  {
    files: ['src/client/**/*.{ts,tsx}', 'offline-calculator/src/app/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    files: ['src/client/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
);
