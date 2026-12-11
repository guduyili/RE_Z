import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['recast-navigation', '@recast-navigation/wasm'],
  },
  build: {
    chunkSizeWarningLimit: 2600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /node_modules[\\/]three[\\/]/, priority: 35 },
            { name: 'rapier', test: /node_modules[\\/](@dimforge[\\/]rapier3d|@react-three[\\/]rapier)/, priority: 30 },
            { name: 'recast', test: /node_modules[\\/](@recast-navigation|recast-navigation)/, priority: 30 },
            { name: 'r3f-postfx', test: /node_modules[\\/](@react-three[\\/]|postprocessing|three-stdlib|maath|troika)/, priority: 20 },
            { name: 'vendor', test: /node_modules[\\/](react|react-dom|scheduler|zustand|howler|lucide-react)/, priority: 10 },
          ],
        },
      },
    },
  },
});
