import { defineConfig } from 'vite';

// Default root deploy. GitHub Pages uses OGURI_WEB_BASE=/repo/.
export default defineConfig({
  base: process.env.OGURI_WEB_BASE || '/',
});
