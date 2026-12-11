import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser only talks to this origin, so the backend needs no CORS setup.
    port: 5180,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8100' },
  },
  test: {
    environment: 'happy-dom',
    setupFiles: './src/test-setup.ts',
    restoreMocks: true,
    unstubGlobals: true,
  },
})
