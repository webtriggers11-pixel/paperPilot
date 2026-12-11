import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { mockApi } from './mock/api.ts'

/** `npm run dev:mock`: the dev server answers /api itself. Builds never reach this. */
const mock: Plugin = {
  name: 'mock-api',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (request.url?.startsWith('/api/')) void mockApi(request, response)
      else next()
    })
  },
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), mode === 'mock' && mock],
  server: {
    // The browser only talks to this origin, so the backend needs no CORS setup.
    port: 5180,
    strictPort: true,
    proxy: mode === 'mock' ? undefined : { '/api': 'http://127.0.0.1:8100' },
  },
  test: {
    environment: 'happy-dom',
    setupFiles: './src/test-setup.ts',
    restoreMocks: true,
    unstubGlobals: true,
  },
}))
