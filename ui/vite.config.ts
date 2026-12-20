import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// One Custom UI bundle serves all three modules; App.tsx picks the screen from the module key.
// Forge serves resources from a sub-path, so asset URLs must be relative.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'build', emptyOutDir: true, sourcemap: false },
  server: { fs: { allow: ['..'] } },
});
