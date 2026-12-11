import { readdir, readFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'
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

/**
 * The files pdf.js loads by name at run time: fonts for PDFs that bring none, character maps,
 * and decoders for scanned pages. Served at /pdfjs/ in development and in the build.
 */
const PDFJS = join(import.meta.dirname, 'node_modules/pdfjs-dist')
const pdfjsFiles: Plugin = {
  name: 'pdfjs-files',
  configureServer(server) {
    server.middlewares.use('/pdfjs', (request, response, next) => {
      const path = normalize(request.url ?? '')
      readFile(join(PDFJS, path)).then((file) => {
        response.setHeader('content-type', path.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream')
        response.end(file)
      }, next)
    })
  },
  async generateBundle() {
    for (const folder of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
      for (const name of await readdir(join(PDFJS, folder))) {
        if (name.startsWith('quickjs')) continue // runs scripts inside PDFs, which we never do
        this.emitFile({ type: 'asset', fileName: `pdfjs/${folder}/${name}`, source: await readFile(join(PDFJS, folder, name)) })
      }
    }
  },
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), pdfjsFiles, mode === 'mock' && mock],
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
    // The colour test reads the stylesheet as text; other CSS stays out of tests.
    css: { include: [/index\.css/] },
  },
}))
